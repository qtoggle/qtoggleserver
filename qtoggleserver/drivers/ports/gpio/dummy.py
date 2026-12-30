from qtoggleserver.core import ports as core_ports
from qtoggleserver.core.typing import NullablePortValue, PortValue
from qtoggleserver.lib import gpio
from qtoggleserver.peripherals import PeripheralPort
from qtoggleserver.utils import json as json_utils


OUTPUT_ATTRDEF = {"type": "boolean", "display_name": "Is Output", "default": False}


class DummyPort(PeripheralPort):
    TYPE = core_ports.TYPE_BOOLEAN
    READ_EXPIRE = False

    def __init__(self, *, output: bool = False, initial_value: PortValue | None = None, **kwargs) -> None:
        self._dummy_value: PortValue = initial_value or 0

        super().__init__(**kwargs)

        self._writable = output

    async def read_value(self) -> NullablePortValue:
        return self.adapt_value_type(self._dummy_value)

    async def write_value(self, value: PortValue) -> None:
        self.debug('writing "%s"', json_utils.dumps(value))
        self._dummy_value = value


class DummyGPIO(gpio.GPIOPeripheral):
    DISPLAY_NAME = "Dummy GPIO"
    DESCRIPTION = "Boolean ports without any hardware, for tests."

    PORT_CLASS = DummyPort
    PORT_PROPERTIES = {"output": OUTPUT_ATTRDEF, "initial_value": gpio.INITIAL_VALUE_ATTRDEF}
