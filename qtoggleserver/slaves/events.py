from typing import TYPE_CHECKING, Any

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

    @classmethod
    def args_from_params(cls, params: GenericJSONDict) -> dict[str, Any]:
        from . import devices  # which itself needs the events

        slave = devices.get(params.get("name"))
        if slave is None:
            raise core_api.APIError(400, "invalid-field", field="params.name")

        return {"slave": slave.with_cached_attrs(params["attrs"]) if "attrs" in params else slave}

    def get_slave(self) -> Slave:
        return self._slave


class SlaveDeviceAdd(SlaveDeviceEvent):
    REQUIRED_ACCESS = core_api.ACCESS_LEVEL_ADMIN
    TYPE = "slave-device-add"

    async def make_params(self) -> GenericJSONDict:
        return self.get_slave().to_json()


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
