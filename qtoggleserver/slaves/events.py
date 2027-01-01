from typing import TYPE_CHECKING

from qtoggleserver.core import api as core_api
from qtoggleserver.core import events as core_events
from qtoggleserver.core.typing import GenericJSONDict


if TYPE_CHECKING:
    from .devices import Slave


class SlaveDeviceEvent(core_events.Event):
    def __init__(self, slave: Slave, timestamp: float | None = None) -> None:
        self._slave = slave

        super().__init__(timestamp)

    def __str__(self) -> str:
        return f"{self._type}({self._slave.get_name()}) event"

    def get_slave(self) -> Slave:
        return self._slave


class SlaveDeviceAdd(SlaveDeviceEvent):
    REQUIRED_ACCESS = core_api.ACCESS_LEVEL_ADMIN
    TYPE = "slave-device-add"

    def __init__(self, slave: Slave, timestamp: float | None = None, old_name: str | None = None) -> None:
        self._old_name: str | None = old_name

        super().__init__(slave, timestamp)

    async def make_params(self) -> GenericJSONDict:
        params = self.get_slave().to_json()
        if self._old_name:
            params["old_name"] = self._old_name

        return params


class SlaveDeviceRemove(SlaveDeviceEvent):
    REQUIRED_ACCESS = core_api.ACCESS_LEVEL_ADMIN
    TYPE = "slave-device-remove"

    async def make_params(self) -> GenericJSONDict:
        return {"name": self.get_slave().get_name()}


class SlaveDeviceUpdate(SlaveDeviceEvent):
    REQUIRED_ACCESS = core_api.ACCESS_LEVEL_ADMIN
    TYPE = "slave-device-update"

    async def make_params(self) -> GenericJSONDict:
        return self.get_slave().to_json()

    def is_duplicate(self, event: core_events.Event) -> bool:
        return isinstance(event, self.__class__) and event.get_slave() == self.get_slave()
