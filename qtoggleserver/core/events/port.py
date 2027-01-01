from typing import TYPE_CHECKING

from qtoggleserver.core import api as core_api
from qtoggleserver.core.typing import GenericJSONDict, NullablePortValue

from .base import Event


if TYPE_CHECKING:
    from qtoggleserver.core.ports import BasePort


class PortEvent(Event):
    def __init__(self, port: BasePort, timestamp: float | None = None) -> None:
        self._port = port

        super().__init__(timestamp)

    def __str__(self) -> str:
        return f"{self._type}({self._port.get_id()}) event"

    def get_port(self) -> BasePort:
        return self._port


class PortAdd(PortEvent):
    REQUIRED_ACCESS = core_api.ACCESS_LEVEL_VIEWONLY
    TYPE = "port-add"

    async def make_params(self) -> GenericJSONDict:
        return await self.get_port().to_json()


class PortRemove(PortEvent):
    REQUIRED_ACCESS = core_api.ACCESS_LEVEL_VIEWONLY
    TYPE = "port-remove"

    def __init__(self, port: BasePort, permanent: bool = False, timestamp: float | None = None) -> None:
        # A port that is not removed permanently may come back, so consumers should keep their data for it
        self._permanent = permanent

        super().__init__(port, timestamp)

    def is_permanent(self) -> bool:
        return self._permanent

    async def make_params(self) -> GenericJSONDict:
        return {"id": self.get_port().get_id(), "permanent": self._permanent}


class PortRename(Event):
    """Not a `PortEvent`, since the port may not be loaded."""

    REQUIRED_ACCESS = core_api.ACCESS_LEVEL_VIEWONLY
    TYPE = "port-rename"

    def __init__(self, id_: str, new_id: str, timestamp: float | None = None) -> None:
        self._id = id_
        self._new_id = new_id

        super().__init__(timestamp)

    def __str__(self) -> str:
        return f"{self._type}({self._id} to {self._new_id}) event"

    def get_id(self) -> str:
        return self._id

    def get_new_id(self) -> str:
        return self._new_id

    async def make_params(self) -> GenericJSONDict:
        return {"id": self._id, "new_id": self._new_id}


class PortUpdate(PortEvent):
    REQUIRED_ACCESS = core_api.ACCESS_LEVEL_VIEWONLY
    TYPE = "port-update"

    async def make_params(self) -> GenericJSONDict:
        return await self.get_port().to_json()

    def is_duplicate(self, event: Event) -> bool:
        return isinstance(event, self.__class__) and event.get_port() == self.get_port()


class ValueChange(PortEvent):
    REQUIRED_ACCESS = core_api.ACCESS_LEVEL_VIEWONLY
    TYPE = "value-change"

    def __init__(self, old_value: NullablePortValue, new_value: NullablePortValue, *args, **kwargs) -> None:
        self.old_value = old_value
        self.new_value = new_value

        super().__init__(*args, **kwargs)

    async def make_params(self) -> GenericJSONDict:
        return {"id": self.get_port().get_id(), "value": self.new_value, "old_value": self.old_value}
