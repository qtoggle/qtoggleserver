from qtoggleserver.core import api as core_api
from qtoggleserver.peripherals import events as peripherals_events
from tests.unit.qtoggleserver.mock.peripherals import MockPeripheral


class TestPeripheralAdd:
    async def test_make_params(self):
        peripheral = MockPeripheral(name="test", dummy_param="v")
        event = peripherals_events.PeripheralAdd(peripheral)

        assert await event.make_params() == peripheral.to_json()
        assert event.TYPE == "peripheral-add"
        assert event.REQUIRED_ACCESS == core_api.ACCESS_LEVEL_ADMIN


class TestPeripheralRemove:
    async def test_make_params(self):
        peripheral = MockPeripheral(name="test", dummy_param="v")
        event = peripherals_events.PeripheralRemove(peripheral)

        assert await event.make_params() == {"id": peripheral.get_id()}
        assert event.TYPE == "peripheral-remove"
        assert event.REQUIRED_ACCESS == core_api.ACCESS_LEVEL_ADMIN


class TestPeripheralUpdate:
    async def test_make_params(self):
        peripheral = MockPeripheral(name="test", dummy_param="v")
        event = peripherals_events.PeripheralUpdate(peripheral)

        assert await event.make_params() == peripheral.to_json()
        assert event.TYPE == "peripheral-update"
        assert event.REQUIRED_ACCESS == core_api.ACCESS_LEVEL_ADMIN

    def test_is_duplicate_true_for_same_peripheral(self):
        peripheral = MockPeripheral(name="test", dummy_param="v")
        event1 = peripherals_events.PeripheralUpdate(peripheral)
        event2 = peripherals_events.PeripheralUpdate(peripheral)

        assert event1.is_duplicate(event2) is True

    def test_is_duplicate_false_for_different_peripherals(self):
        peripheral1 = MockPeripheral(name="test1", dummy_param="v")
        peripheral2 = MockPeripheral(name="test2", dummy_param="v")
        event1 = peripherals_events.PeripheralUpdate(peripheral1)
        event2 = peripherals_events.PeripheralUpdate(peripheral2)

        assert event1.is_duplicate(event2) is False

    async def test_old_id(self):
        """Should tell the old id after a rename, also when a later update comes before the client gets this one."""

        peripheral = MockPeripheral(name="new", dummy_param="v")
        renamed = peripherals_events.PeripheralUpdate(peripheral, old_id="old")
        later = peripherals_events.PeripheralUpdate(peripheral)

        assert await renamed.make_params() == peripheral.to_json() | {"old_id": "old"}
        assert await later.make_params() == peripheral.to_json()
        assert later.is_duplicate(renamed) is False
        assert renamed.is_duplicate(later) is True
