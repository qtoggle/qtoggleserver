import pytest

from qtoggleserver import peripherals, persist
from qtoggleserver.conf import settings
from qtoggleserver.core.instances import DriverLoadError


class TestAdd:
    async def test_no_such_module_raises_driver_load_error(self, mock_persist_driver):
        with pytest.raises(DriverLoadError):
            await peripherals.add({"driver": "tests.unit.qtoggleserver.mock.no_such_module.SomeClass"})

    async def test_no_such_attr_raises_driver_load_error(self, mock_persist_driver):
        with pytest.raises(DriverLoadError):
            await peripherals.add({"driver": "tests.unit.qtoggleserver.mock.peripherals.NoSuchClass"})

    async def test_non_dynload_error_is_not_masked_as_driver_load_error(self, mock_persist_driver):
        # A bug unrelated to module/attribute lookup (here: a malformed driver path with no dot,
        # which makes load_attr's `m, attr = attr_path.rsplit(".", 1)` raise ValueError) must
        # propagate as-is instead of being reported as a misleading "no such driver" error.
        with pytest.raises(ValueError):
            await peripherals.add({"driver": "no_dot_in_this_path"})

    async def test_invalid_name_raises(self, mock_persist_driver):
        with pytest.raises(peripherals.InvalidPeripheralName):
            await peripherals.add(
                {"driver": "tests.unit.qtoggleserver.mock.peripherals.MockPeripheral", "name": "bad name"}
            )
        assert peripherals.get("bad name") is None

    async def test_dotted_name_allowed(self, mock_persist_driver):
        peripheral = await peripherals.add(
            {
                "driver": "tests.unit.qtoggleserver.mock.peripherals.MockPeripheral",
                "dummy_param": "v",
                "name": "tablet.led",
            }
        )
        try:
            assert peripheral.get_name() == "tablet.led"
        finally:
            await peripherals.remove(peripheral.get_id(), persisted_data=True)

    async def test_persists_display_name(self, mock_persist_driver):
        peripheral = await peripherals.add(
            {
                "driver": "tests.unit.qtoggleserver.mock.peripherals.MockPeripheral",
                "dummy_param": "dummy_value",
                "name": "peripheral_with_display_name",
                "display_name": "Peripheral Display Name",
            }
        )

        try:
            persisted = await persist.get("peripherals", peripheral.get_id())
            assert persisted is not None
            assert persisted["display_name"] == "Peripheral Display Name"
        finally:
            await peripherals.remove(peripheral.get_id(), persisted_data=True)

    async def test_does_not_persist_when_persisted_data_is_false(self, mock_persist_driver):
        peripheral = await peripherals.add(
            {
                "driver": "tests.unit.qtoggleserver.mock.peripherals.MockPeripheral",
                "dummy_param": "dummy_value",
                "name": "peripheral_without_persisted_data",
            },
            persisted_data=False,
        )

        try:
            assert await persist.get("peripherals", peripheral.get_id()) is None
        finally:
            await peripherals.remove(peripheral.get_id(), persisted_data=False)

    async def test_defaults_display_name_to_empty_string(self, mock_persist_driver):
        peripheral = await peripherals.add(
            {
                "driver": "tests.unit.qtoggleserver.mock.peripherals.MockPeripheral",
                "dummy_param": "dummy_value",
                "name": "peripheral_without_display_name",
            }
        )

        try:
            assert peripheral.get_display_name() == ""
            persisted = await persist.get("peripherals", peripheral.get_id())
            assert persisted is not None
            assert persisted["display_name"] == ""
        finally:
            await peripherals.remove(peripheral.get_id(), persisted_data=True)

    async def test_legacy_flat_payload_does_not_treat_display_name_as_driver_param(self, mock_persist_driver):
        peripheral = await peripherals.add(
            {
                "driver": "tests.unit.qtoggleserver.mock.peripherals.MockPeripheral",
                "dummy_param": "dummy_value",
                "name": "legacy_peripheral_with_display_name",
                "display_name": "Legacy Display Name",
            }
        )

        try:
            assert peripheral.get_params() == {"dummy_param": "dummy_value"}
        finally:
            await peripherals.remove(peripheral.get_id(), persisted_data=True)

    async def test_normalizes_legacy_null_display_name_to_empty_string(self, mock_persist_driver):
        peripheral = await peripherals.add(
            {
                "driver": "tests.unit.qtoggleserver.mock.peripherals.MockPeripheral",
                "dummy_param": "dummy_value",
                "name": "legacy_null_display_name",
                "display_name": None,
            }
        )

        try:
            assert peripheral.get_display_name() == ""
            assert peripheral.to_json()["display_name"] == ""
        finally:
            await peripherals.remove(peripheral.get_id(), persisted_data=True)


class TestRemove:
    async def test_drops_pending_ports_update(self, mock_persist_driver, mocker):
        peripheral = await peripherals.add(
            {"driver": "tests.unit.qtoggleserver.mock.peripherals.MockPeripheral", "dummy_param": "v", "name": "p1"}
        )
        spy_stop = mocker.patch.object(peripheral, "stop_ports_update")

        await peripherals.remove(peripheral.get_id())

        spy_stop.assert_called_once_with()


class TestInit:
    DRIVER = "tests.unit.qtoggleserver.mock.peripherals.MockPeripheral"

    @pytest.fixture(autouse=True)
    async def cleanup(self, mock_persist_driver):
        yield
        for p in list(peripherals.get_all()):
            await peripherals.remove(p.get_id())

    async def test_saved_peripheral_keeps_id(self, mocker):
        mocker.patch.object(settings, "peripherals", [])
        p = await peripherals.add({"driver": self.DRIVER, "params": {"dummy_param": "v"}})
        await peripherals.remove(p.get_id(), persisted_data=False)

        await peripherals.init()

        assert [p.get_id() for p in peripherals.get_all()] == [p.get_id()]

    async def test_static_peripheral_id_stays_the_same(self, mocker):
        """It isn't saved, so the id must come out the same at each start."""
        args = {"driver": self.DRIVER, "dummy_param": "value1", "config": {"b": 1, "a": {"d": 1, "c": 2}}}
        reordered_args = {"config": {"a": {"c": 2, "d": 1}, "b": 1}, "dummy_param": "value1", "driver": self.DRIVER}

        ids = []
        for a in (args, reordered_args, {"driver": self.DRIVER, "dummy_param": "value1"}):
            mocker.patch.object(settings, "peripherals", [a])
            await peripherals.init()
            ids += [p.get_id() for p in peripherals.get_all()]
            await peripherals.remove(ids[-1], persisted_data=False)

        assert ids[0] == ids[1]
        assert ids[2] == "peripheral_b0a4ab4c"
