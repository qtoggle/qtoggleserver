from typing import Any

from qtoggleserver.core import api as core_api
from qtoggleserver.core.device import attrs as core_device_attrs
from qtoggleserver.core.typing import Attributes, GenericJSONDict

from .base import Event


class DeviceEvent(Event):
    @classmethod
    def args_from_params(cls, params: GenericJSONDict) -> dict[str, Any]:
        return {}

    async def get_attrs(self) -> Attributes:
        return await core_device_attrs.to_json()


class DeviceUpdate(DeviceEvent):
    REQUIRED_ACCESS = core_api.ACCESS_LEVEL_ADMIN
    TYPE = "device-update"

    async def make_params(self) -> GenericJSONDict:
        return await self.get_attrs()

    def is_duplicate(self, event: Event) -> bool:
        return isinstance(event, self.__class__)


class FullUpdate(DeviceEvent):
    REQUIRED_ACCESS = core_api.ACCESS_LEVEL_VIEWONLY
    TYPE = "full-update"

    def __init__(self, *args, **kwargs) -> None:
        super().__init__(*args, **kwargs)

        # It has no params, so sessions can queue one without triggering it
        self._params = {}

    def is_duplicate(self, event: Event) -> bool:
        return isinstance(event, self.__class__)
