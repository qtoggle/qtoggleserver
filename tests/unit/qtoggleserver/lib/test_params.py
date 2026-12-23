import jsonschema
import pytest

from qtoggleserver.core import attrdefs as core_attrdefs
from qtoggleserver.lib.ble import BLEPeripheral
from qtoggleserver.lib.onewire import OneWirePeripheral
from qtoggleserver.lib.polled import PolledPeripheral
from qtoggleserver.peripherals import Peripheral


@pytest.mark.parametrize("driver_class", [Peripheral, PolledPeripheral, BLEPeripheral, OneWirePeripheral])
def test_params_are_described(driver_class):
    for name, attrdef in driver_class.get_params_attrdef()["properties"].items():
        assert attrdef["display_name"] and attrdef["description"], name
        if "default" in attrdef:
            jsonschema.validate(attrdef["default"], core_attrdefs.to_schema(attrdef))
