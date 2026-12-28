import asyncio
import logging

from qtoggleserver.core.device import attrs as core_device_attrs
from qtoggleserver.core.device.exceptions import DeviceAttributeException
from qtoggleserver.core.typing import Attribute, AttributeDefinition
from qtoggleserver.utils.cmd import run_get_cmd, run_set_cmd


logger = logging.getLogger(__name__)


class CmdLineAttrDef(core_device_attrs.AttrDefDriver):
    ATTRDEF = {"type": "string"}

    def __init__(self, *, get_cmd: str, set_cmd: str | None = None, cache_lifetime: int = 0, **kwargs) -> None:
        self._get_cmd: str = get_cmd
        self._set_cmd: str | None = set_cmd
        self._cache_lifetime: int = cache_lifetime

        super().__init__(**kwargs)

    def get_attrdef(self) -> AttributeDefinition:
        return self.ATTRDEF | {"modifiable": self._set_cmd is not None}

    def get_cache_lifetime(self) -> int:
        return self._cache_lifetime

    async def get_value(self) -> Attribute:
        result = await asyncio.to_thread(
            run_get_cmd,
            self._get_cmd,
            cmd_name="attrdef getter",
            required_fields=["value"],
            exc_class=DeviceAttributeException,
        )
        value = result["value"]
        if self._attrdef["type"] == "boolean":
            return value.lower() == "true"
        elif self._attrdef["type"] == "number":
            try:
                return int(value)
            except ValueError:
                try:
                    return float(value)
                except ValueError:
                    logger.error('got unexpected value "%s"', value)
                    return None
        else:
            return value

    async def set_value(self, value: Attribute) -> None:
        if self._attrdef["type"] == "boolean":
            value_str = ["false", "true"][value]
        else:
            value_str = str(value)
        await asyncio.to_thread(
            run_set_cmd,
            self._set_cmd,
            cmd_name="attrdef setter",
            exc_class=DeviceAttributeException,
            value=value_str,
        )
