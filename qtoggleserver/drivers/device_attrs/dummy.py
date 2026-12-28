from qtoggleserver.core.device import attrs as core_device_attrs
from qtoggleserver.core.typing import Attribute


class DummyAttrDef(core_device_attrs.AttrDefDriver):
    ATTRDEF = {"type": "string", "modifiable": True, "_persisted": True}

    def __init__(self, **kwargs) -> None:
        self._value: Attribute | None = None

        super().__init__(**kwargs)

    async def get_value(self) -> Attribute:
        return self._value

    async def set_value(self, value: Attribute) -> None:
        self._value = value
