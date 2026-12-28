import copy

from typing import TYPE_CHECKING, Any

from qtoggleserver.core import api as core_api
from qtoggleserver.core.typing import Attribute, GenericJSONDict, NullablePortValue

from .base import Event


if TYPE_CHECKING:
    from qtoggleserver.core.ports import BasePort


class PortEvent(Event):
    def __init__(self, port: BasePort, timestamp: float | None = None) -> None:
        self._port = port

        super().__init__(timestamp)

    def __str__(self) -> str:
        return f"{self._type}({self._port.get_id()}) event"

    @classmethod
    def args_from_params(cls, params: GenericJSONDict) -> dict[str, Any]:
        from qtoggleserver.core import ports as core_ports  # which itself needs the events

        port = core_ports.get(params.get("id"))
        if port is None:
            raise core_api.APIError(400, "invalid-field", field="params.id")

        # Templates ask the port about itself, so give them one that answers with the params
        async def get_attr(name: str) -> Attribute | None:
            return params[name] if name in params else await port.get_attr(name)

        stand_in = copy.copy(port)
        stand_in.get_attr = get_attr
        if "value" in params:
            stand_in.get_last_value = stand_in.get_last_read_value = lambda: params["value"]

        return {"port": stand_in}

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

    @classmethod
    def args_from_params(cls, params: GenericJSONDict) -> dict[str, Any]:
        return super().args_from_params(params) | {"permanent": bool(params.get("permanent"))}

    def is_permanent(self) -> bool:
        return self._permanent

    async def make_params(self) -> GenericJSONDict:
        return {"id": self.get_port().get_id(), "permanent": self._permanent}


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

    @classmethod
    def args_from_params(cls, params: GenericJSONDict) -> dict[str, Any]:
        args = super().args_from_params(params)
        port = args["port"]
        is_boolean = port.get_type() == "boolean"
        for name in ("value", "old_value"):
            value = params.get(name)
            if value is not None and (not isinstance(value, (int, float)) or isinstance(value, bool) != is_boolean):
                raise core_api.APIError(400, "invalid-field", field=f"params.{name}")
            args["new_value" if name == "value" else name] = None if value is None else port.adapt_value_type(value)

        return args

    async def make_params(self) -> GenericJSONDict:
        return {"id": self.get_port().get_id(), "value": self.new_value, "old_value": self.old_value}
