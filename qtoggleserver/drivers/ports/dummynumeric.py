from qtoggleserver.core import ports as core_ports
from qtoggleserver.lib import gpio

from .gpio import dummy


class DummyNumericPort(dummy.DummyPort):
    TYPE = core_ports.TYPE_NUMBER


class DummyNumeric(gpio.GPIOPeripheral):
    DISPLAY_NAME = "Dummy Numeric"
    DESCRIPTION = "Number ports without any hardware, for tests."

    PORT_CLASS = DummyNumericPort
    PORT_PROPERTIES = {
        "output": dummy.OUTPUT_ATTRDEF,
        "initial_value": gpio.INITIAL_VALUE_ATTRDEF | {"type": "number"},
    }
    CONFIG_ID_PREFIX = "numeric"
