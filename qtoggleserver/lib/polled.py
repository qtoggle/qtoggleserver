import abc
import asyncio
import logging
import time

from typing import cast

from qtoggleserver.core import main
from qtoggleserver.core.typing import PortValue
from qtoggleserver.peripherals import Peripheral, PeripheralPort


class PolledPeripheral(Peripheral, metaclass=abc.ABCMeta):
    DEFAULT_POLL_INTERVAL = 60
    DEFAULT_RETRY_COUNT = 0
    DEFAULT_RETRY_POLL_INTERVAL = 60
    POLL_AFTER_WRITE = False
    TRIGGER_UPDATE_AFTER_POLL = False

    PARAMS = {
        "poll_interval": {
            "display_name": "Polling Interval",
            "description": "How often to read the peripheral. Set it to 0 to turn polling off.",
            "unit": "seconds",
            "min": 0,
            "max": 86400,
            "default": lambda cls: cls.DEFAULT_POLL_INTERVAL,
            "group": "Polling",
            "order": 100,
        },
        "retry_count": {
            "display_name": "Retry Count",
            "description": "How many times to retry a failed read before the peripheral goes offline.",
            "min": 0,
            "default": lambda cls: cls.DEFAULT_RETRY_COUNT,
            "group": "Polling",
            "order": 110,
        },
        "retry_poll_interval": {
            "display_name": "Retry Interval",
            "description": "How long to wait after a failed read. A shorter polling interval takes precedence.",
            "unit": "seconds",
            "min": 0,
            "default": lambda cls: cls.DEFAULT_RETRY_POLL_INTERVAL,
            "group": "Polling",
            "order": 120,
        },
    }

    logger = logging.getLogger(__name__)

    def __init__(
        self, *, poll_interval: int = -1, retry_poll_interval: int = -1, retry_count: int = -1, **kwargs
    ) -> None:
        self._polling: bool = False
        self._poll_stopped: bool = False
        self._poll_task: asyncio.Task | None = None
        self._poll_interval: int = poll_interval if poll_interval >= 0 else self.DEFAULT_POLL_INTERVAL
        self._poll_error: Exception | None = None
        self._retry_poll_interval: int = (
            retry_poll_interval if retry_poll_interval >= 0 else self.DEFAULT_RETRY_POLL_INTERVAL
        )
        self._retry_count: int = retry_count if retry_count >= 0 else self.DEFAULT_RETRY_COUNT
        self._retry_counter: int = 0
        self._last_poll_time: int | None = None

        super().__init__(**kwargs)

    async def _poll_loop(self) -> None:
        self.debug("polling started")
        self._polling = True
        self._retry_counter = 0

        while self._polling:
            try:
                if not main.loop:
                    # Skip polling during startup, while `main.loop` isn't initialized yet
                    await asyncio.sleep(1)
                    continue

                try:
                    await self.run_poll()
                except asyncio.CancelledError:
                    raise
                except Exception as e:
                    retry_poll_interval = min(self._retry_poll_interval, self._poll_interval)
                    self.error(
                        "polling failed (retrying in %s seconds, %s/%s): %s",
                        retry_poll_interval,
                        self._retry_counter + 1,
                        self._retry_count,
                        e,
                        exc_info=True,
                    )
                    self._poll_error = e
                    self._retry_counter += 1
                    if self._retry_counter > self._retry_count:
                        self.set_online(False)
                    await asyncio.sleep(retry_poll_interval)
                    continue

                # Clear poll error, as the poll call has been successful
                self._poll_error = None
                self._retry_counter = 0
                self.set_online(True)

                if self.TRIGGER_UPDATE_AFTER_POLL:
                    self.trigger_port_update_fire_and_forget()

                await asyncio.sleep(self._poll_interval)
            except asyncio.CancelledError:
                self.debug("polling task cancelled")
                break

        self._poll_task = None
        self.debug("polling stopped")

    def get_poll_error(self) -> Exception:
        return self._poll_error

    def has_poll_error(self) -> bool:
        return bool(self._poll_error)

    @abc.abstractmethod
    async def poll(self) -> None:
        raise NotImplementedError()

    async def run_poll(self) -> None:
        """Call `poll()` and, if it succeeds, record when it started. Polled values are at least that recent."""

        started = int(time.time() * 1000)
        await self.poll()
        self._last_poll_time = started

    def get_last_poll_time(self) -> int | None:
        """Return when the latest successful poll started, in milliseconds."""

        return self._last_poll_time

    async def handle_enable(self) -> None:
        if self._poll_interval:
            self._poll_task = asyncio.create_task(self._poll_loop())

    async def handle_disable(self) -> None:
        if self._poll_task:
            self._polling = False  # will stop poll loop
            self._poll_task.cancel()
            try:
                await self._poll_task
            except asyncio.CancelledError:
                pass

        self._poll_error = None
        self._retry_counter = 0

    async def handle_cleanup(self) -> None:
        # Stop polling first, as it may need the thread that the base class stops
        if self._poll_task and not self._poll_task.done():
            self._polling = False
            self._poll_task.cancel()
            try:
                await self._poll_task
            except asyncio.CancelledError:
                pass

        await super().handle_cleanup()


class PolledPort(PeripheralPort, metaclass=abc.ABCMeta):
    def get_peripheral(self) -> PolledPeripheral:
        return cast(PolledPeripheral, super().get_peripheral())

    def get_read_value_time(self) -> int | None:
        # Values come from the latest poll, which may predate a write that has completed since
        return self.get_peripheral().get_last_poll_time()

    async def _write_value_safe(self, value: PortValue, transformed_value: PortValue) -> None:
        await super()._write_value_safe(value, transformed_value)

        # Poll values immediately after writing, if peripheral requires it
        peripheral = self.get_peripheral()
        if peripheral.POLL_AFTER_WRITE:
            await peripheral.run_poll()
            if peripheral.TRIGGER_UPDATE_AFTER_POLL:
                peripheral.trigger_port_update_fire_and_forget()
