import pytest

from qtoggleserver import peripherals, persist
from qtoggleserver.conf import settings
from qtoggleserver.core.drivers import DriverLoadError, DuplicateDriverID
from qtoggleserver.drivers.peripherals.gpio import GPIO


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

    async def test_duplicate_name(self, mock_persist_driver):
        args = {"driver": "tests.unit.qtoggleserver.mock.peripherals.MockPeripheral", "dummy_param": "v", "name": "p1"}
        peripheral = await peripherals.add(args)
        try:
            with pytest.raises(DuplicateDriverID):
                await peripherals.add(args)
            assert peripherals.get("p1") is peripheral
        finally:
            await peripherals.remove("p1")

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
    async def test_stops_updates(self, mock_persist_driver, mocker):
        peripheral = await peripherals.add(
            {"driver": "tests.unit.qtoggleserver.mock.peripherals.MockPeripheral", "dummy_param": "v", "name": "p1"}
        )
        spy_stop = mocker.patch.object(peripheral, "stop_updates")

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


class TestConfigImport:
    DRIVER = "tests.unit.qtoggleserver.mock.peripherals.MockPeripheral"

    @pytest.fixture(autouse=True)
    async def cleanup(self, mock_persist_driver):
        yield
        for p in list(peripherals.get_all()):
            await peripherals.remove(p.get_id())

    @pytest.fixture
    def start(self, mocker):
        """Start as if the server had just been restarted, with some peripherals in the config file."""

        async def start(*config: dict) -> list:
            for p in list(peripherals.get_all()):
                await peripherals.remove(p.get_id(), persisted_data=False)
            mocker.patch.object(settings, "peripherals", list(config))
            await peripherals.init()
            return list(peripherals.get_all())

        return start

    async def test_saves_them(self, start):
        flat = {"driver": self.DRIVER, "name": "p1", "display_name": "P1", "force_enabled": False, "dummy_param": "v1"}
        nested = {"driver": self.DRIVER, "name": "p2", "params": {"dummy_param": "v2"}}

        for ps in (await start(flat, nested), await start()):  # they are still there without the config
            assert [p.to_persisted() for p in ps] == [
                {
                    "driver": self.DRIVER,
                    "name": "p1",
                    "display_name": "P1",
                    "force_enabled": False,
                    "params": {"dummy_param": "v1"},
                },
                {
                    "driver": self.DRIVER,
                    "name": "p2",
                    "display_name": "",
                    "force_enabled": None,
                    "params": {"dummy_param": "v2"},
                },
            ]

    async def test_only_once(self, start):
        """Peripherals that were removed or changed must stay that way."""
        config = [{"driver": self.DRIVER, "name": f"p{i}", "dummy_param": "v"} for i in (1, 2)]
        await start(*config)
        await peripherals.remove("p1")
        await peripherals.manager.replace("p2", {"driver": self.DRIVER, "name": "p2", "params": {"dummy_param": "new"}})

        ps = await start(*config)

        assert [(p.get_id(), p.get_params()) for p in ps] == [("p2", {"dummy_param": "new"})]

    async def test_keeps_the_ids_of_unnamed_ones(self, start):
        """Older versions made the ids from the params, in any order."""
        config = {"b": 1, "a": {"d": 1, "c": 2}}
        reordered_config = {"a": {"c": 2, "d": 1}, "b": 1}

        ps = await start(
            {"driver": self.DRIVER, "dummy_param": "value1"},
            {"driver": self.DRIVER, "dummy_param": "value1", "config": config},
            {"config": reordered_config, "dummy_param": "value1", "driver": self.DRIVER},
        )

        assert [p.get_id() for p in ps] == ["peripheral_b0a4ab4c", "peripheral_f1ad9ffe"]

    async def test_keeps_the_saved_ones(self, start):
        await peripherals.add({"driver": self.DRIVER, "name": "saved", "params": {"dummy_param": "v"}})

        ps = await start({"driver": self.DRIVER, "name": "p1", "dummy_param": "v"})

        assert {p.get_id() for p in ps} == {"saved", "p1"}

    async def test_bad_entries(self, start):
        """They must stop neither the server nor the others. One whose driver is missing is kept."""
        ps = await start(
            {"name": "no_driver"},
            {"driver": "no_dot", "dummy_param": "v"},
            {"driver": self.DRIVER, "params": None},
            {"driver": "no.such.Driver", "name": "p1", "dummy_param": "v"},
            {"driver": self.DRIVER, "name": "p2", "dummy_param": "v"},
            {"driver": self.DRIVER, "name": "p2", "dummy_param": "duplicate"},
        )

        assert [(p.get_driver(), p.get_params()) for p in ps if p.get_error()] == [
            ("no_dot", {"dummy_param": "v"}),
            ("no.such.Driver", {"dummy_param": "v"}),
        ]
        assert [(p.get_id(), p.get_params()) for p in ps if not p.get_error()] == [("p2", {"dummy_param": "v"})]
        assert await persist.get("peripherals", "p1") is not None


class AddonGPIO(GPIO):
    """Stands for the driver of an add-on."""


class TestConfigPortsImport:
    OLD_GPIO = "qtoggleserver.drivers.ports.gpio.GPIO"
    GPIO = "qtoggleserver.drivers.peripherals.gpio.GPIO"
    ADDON = f"{__name__}.AddonGPIO"

    @pytest.fixture
    async def start(self, mocker, mock_persist_driver):
        """Start as if the server had just been restarted, with some ports in the config file."""

        async def start(*config: dict) -> dict:
            for p in list(peripherals.get_all()):
                await peripherals.remove(p.get_id(), persisted_data=False)
            mocker.patch.object(settings, "ports", list(config))
            await peripherals.init()
            return {p.get_driver(): p for p in peripherals.get_all()}

        yield start

        for p in list(peripherals.get_all()):
            await peripherals.remove(p.get_id())

    async def test_one_peripheral_for_each_driver(self, start):
        ps = await start(
            {"driver": self.OLD_GPIO, "no": 1, "def_output": True},
            {"driver": self.ADDON, "no": 1},
            {"driver": self.OLD_GPIO, "no": 2, "def_value": True},
        )

        assert ps[self.GPIO].get_params() == {
            "ports": {"gpio1": {"no": 1, "output": True}, "gpio2": {"no": 2, "initial_value": True}}
        }
        assert ps[self.ADDON].get_params() == {"ports": {"gpio1": {"no": 1}}}
        assert ps[self.GPIO].get_name() is None

    async def test_only_once(self, start):
        config = {"driver": self.OLD_GPIO, "no": 1}
        ps = await start(config)
        await peripherals.remove(ps[self.GPIO].get_id())

        assert not await start(config)

    @pytest.mark.parametrize("driver", ["missing.Driver", "tests.unit.qtoggleserver.mock.ports.MockBooleanPort"])
    async def test_failed_driver_is_tried_again(self, start, mocker, driver):
        config = [{"driver": driver, "no": 1}, {"driver": self.OLD_GPIO, "no": 1}]
        assert list(await start(*config)) == [self.GPIO]

        # The add-on has been installed, or updated
        load_driver = peripherals.manager.load_driver
        mocker.patch.object(
            peripherals.manager,
            "load_driver",
            side_effect=lambda d: load_driver(self.ADDON if d == driver else d),
        )
        assert set(await start(*config)) == {self.GPIO, driver}


async def test_own_drivers_are_listed(mock_persist_driver):
    drivers = {d["driver"]: d for d in await peripherals.get_drivers()}

    assert drivers["qtoggleserver.drivers.peripherals.gpio.GPIO"]["display_name"] == "GPIO"
