import abc
import logging
import time

from qtoggleserver import system
from qtoggleserver.core import api as core_api
from qtoggleserver.core.typing import GenericJSONDict
from qtoggleserver.utils import logging as logging_utils
from qtoggleserver.utils.drivers import DriverMixin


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

    FIRE_AND_FORGET = True

    logger = logger

    def __init__(self, *, display_name: str = "", enabled: bool = True, **kwargs) -> None:
        DriverMixin.__init__(self)

        self._display_name: str = display_name
        self._enabled: bool = enabled

        logging_utils.LoggableMixin.__init__(self, self.get_id(), self.logger)

    def __str__(self) -> str:
        return f"event handler {self.get_id()}"

    def get_display_name(self) -> str:
        return self._display_name

    def is_enabled(self) -> bool:
        return self._enabled

    def to_persisted(self) -> GenericJSONDict:
        return super().to_persisted() | {"display_name": self._display_name, "enabled": self._enabled}

    @abc.abstractmethod
    async def handle_event(self, event: Event) -> None:
        raise NotImplementedError()

    async def cleanup(self) -> None:
        """Release what the constructor or the handled events have started, such as tasks and connections."""

    def is_fire_and_forget(self) -> bool:
        return self.FIRE_AND_FORGET
