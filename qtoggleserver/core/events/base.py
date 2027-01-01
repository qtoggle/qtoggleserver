import abc
import asyncio
import logging
import time

from collections import deque
from typing import Any

from qtoggleserver import system
from qtoggleserver.core import api as core_api
from qtoggleserver.core.drivers import DriverMixin
from qtoggleserver.core.references import Renames
from qtoggleserver.core.typing import GenericJSONDict
from qtoggleserver.utils import logging as logging_utils


logger = logging.getLogger(__package__)


class Event(metaclass=abc.ABCMeta):
    REQUIRED_ACCESS = core_api.ACCESS_LEVEL_NONE
    TYPE = "base-event"

    def __init__(self, timestamp: float | None = None) -> None:
        self._type: str = self.TYPE
        if timestamp is None:
            if system.date.has_real_date_time():
                timestamp = time.time()
            else:
                timestamp = 0

        self._timestamp: float = timestamp
        self._params: GenericJSONDict | None = None

    def __str__(self) -> str:
        return f"{self._type} event"

    async def to_json(self) -> GenericJSONDict:
        return {
            "type": self._type,
            "params": self.get_params(),
        }

    async def init_params(self) -> None:
        self._params = await self.make_params()

    async def make_params(self) -> GenericJSONDict:
        return {}

    def get_params(self) -> GenericJSONDict:
        if self._params is None:
            raise RuntimeError("Parameters are uninitialized")

        return self._params

    def get_type(self) -> str:
        return self._type

    def get_timestamp(self) -> float:
        return self._timestamp

    def is_duplicate(self, event: Event) -> bool:
        return False


class Handler(DriverMixin, logging_utils.LoggableMixin, metaclass=abc.ABCMeta):
    ID_PREFIX = "handler"
    BASE_FIELDS = ("display_name", "enabled")

    PROCESS_TIMEOUT = 30  # seconds, for each event
    STOP_TIMEOUT = 10  # seconds
    QUEUE_SIZE = 10000  # far more than there are ports, since all of them may change at once

    logger = logger

    def __init__(self, *, display_name: str = "", enabled: bool = True, **kwargs) -> None:
        DriverMixin.__init__(self)

        self._display_name: str = display_name
        self._enabled: bool = enabled
        self._queue: deque[Event] = deque(maxlen=self.QUEUE_SIZE)  # drops the oldest when full
        self._falling_behind: bool = False
        self._worker_task: asyncio.Task | None = None  # runs while there are events to handle
        self._processing_lock: asyncio.Lock = asyncio.Lock()  # one event at a time, also a fake one

        logging_utils.LoggableMixin.__init__(self, self.get_id(), self.logger)

    def __str__(self) -> str:
        if self._display_name:
            return f"event handler {self._display_name} ({self.get_id()})"

        return f"event handler {self.get_id()}"

    def log(self, level: int, msg: str, *args, **kwargs) -> None:
        # Users only know handlers by their display names, while the logger has the id
        if self._display_name:
            name = self._display_name.replace("%", "%%") if args else self._display_name
            msg = f"{name}: {msg}"

        super().log(level, msg, *args, **kwargs)

    def get_display_name(self) -> str:
        return self._display_name

    def set_display_name(self, display_name: str) -> None:
        self._display_name = display_name

    def is_enabled(self) -> bool:
        return self._enabled

    @classmethod
    def replace_references(cls, params: dict[str, Any], renames: Renames) -> dict[str, Any]:
        """Return `params` with old names replaced. Drivers whose params mention ports, slaves or peripherals extend
        it. The params may also be those of a profile, so any of them may be missing."""

        return params

    def supports_fake_events(self) -> bool:
        """Tell whether `handle_fake_event()` works, given the params."""

        return False

    def to_json(self, hide_sensitive: bool = True) -> GenericJSONDict:
        return super().to_json(hide_sensitive) | {
            "display_name": self._display_name,
            "enabled": self._enabled,
            "testable": self.supports_fake_events(),
        }

    def to_persisted(self) -> GenericJSONDict:
        return super().to_persisted() | {"display_name": self._display_name, "enabled": self._enabled}

    def handle_event(self, event: Event) -> None:
        """Take an event, which the handler works on in the background, after those that came before."""

        if len(self._queue) == self.QUEUE_SIZE and not self._falling_behind:
            self._falling_behind = True
            self.warning("falling behind with %d events, dropping the oldest ones", self.QUEUE_SIZE)

        self._queue.append(event)
        if not self._worker_task:
            self._worker_task = asyncio.create_task(self._process_queue())

    async def handle_fake_event(self, event: Event) -> None:
        """Handle a fake event, before those in the queue. Errors reach the caller, unlike those of real events."""

        async with self._processing_lock, asyncio.timeout(self.PROCESS_TIMEOUT):
            await self.process_fake_event(event)

    async def _process_queue(self) -> None:
        try:
            while self._queue:
                event = self._queue.popleft()
                async with self._processing_lock:
                    try:
                        async with asyncio.timeout(self.PROCESS_TIMEOUT) as timeout:
                            await self.process_event(event)
                    except Exception:
                        if timeout.expired():
                            self.error("gave up on %s after %d seconds", event, self.PROCESS_TIMEOUT)
                        else:
                            self.error("failed to handle %s", event, exc_info=True)
                await asyncio.sleep(0)  # let others run, in case that handling the event didn't
            self._falling_behind = False
        finally:
            self._worker_task = None

    async def prepare(self) -> None:
        """Get ready for the first event. The server may have been running for a while."""

    async def stop(self) -> None:
        """Turn the handler off for good: take no more events, finish with those that it has, then clean up."""

        self._enabled = False

        if worker_task := self._worker_task:
            _, pending = await asyncio.wait([worker_task], timeout=self.STOP_TIMEOUT)
            if pending:
                self.warning("giving up on %d events", len(self._queue) + 1)
                worker_task.cancel()
                await asyncio.wait([worker_task], timeout=1)

        try:
            await self.cleanup()
        except Exception:
            self.error("failed to clean up", exc_info=True)

    @abc.abstractmethod
    async def process_event(self, event: Event) -> None:
        """Do the work for an event. Drivers implement it."""

        raise NotImplementedError()

    async def process_fake_event(self, event: Event) -> None:
        """Do the work for a fake event. Drivers that support fake events implement it."""

        raise NotImplementedError()

    async def cleanup(self) -> None:
        """Release what the constructor or the handled events have started, such as tasks and connections."""


class ImmediateHandler(Handler):
    """A handler whose work must be done before `trigger()` returns. Since it can't wait for anything, it can't hold up
    the server."""

    def handle_event(self, event: Event) -> None:
        try:
            self.process_event_now(event)
        except Exception:
            self.error("failed to handle %s", event, exc_info=True)

    async def process_event(self, event: Event) -> None:
        self.process_event_now(event)

    @abc.abstractmethod
    def process_event_now(self, event: Event) -> None:
        raise NotImplementedError()
