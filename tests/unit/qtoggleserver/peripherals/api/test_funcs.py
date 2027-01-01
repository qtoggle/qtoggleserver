import asyncio
import re

import pytest

from qtoggleserver import peripherals, persist
from qtoggleserver.core import api as core_api
from qtoggleserver.core import events as core_events
from qtoggleserver.core import port_prefixes
from qtoggleserver.core import ports as core_ports
from qtoggleserver.core import references as core_references
from qtoggleserver.core.drivers import DriverLoadError
from qtoggleserver.core.ports import BasePort
from qtoggleserver.peripherals.api import funcs as peripherals_api_funcs
from qtoggleserver.peripherals.events import PeripheralUpdate
from qtoggleserver.slaves import devices as slaves_devices
from qtoggleserver.slaves.devices import Slave
from tests.unit.qtoggleserver.mock.peripherals import MockPeripheral, MockPeripheralPort, make_mock_peripheral
from tests.unit.qtoggleserver.mock.ports import MockNumberPort


MOCK_PERIPHERAL1_DATA = {
    "driver": "tests.unit.qtoggleserver.mock.peripherals.MockPeripheral",
    "driver_display_name": "MockPeripheral",
    "params": {"dummy_param": "dummy_value1"},
    "name": "peripheral1",
    "display_name": "",
    "id": "peripheral1",
    "enabled": False,
    "force_enabled": None,
    "online": False,
    "error": None,
    "profile_id": None,
    "ports": [],
}

MOCK_PERIPHERAL2_DATA = {
    "driver": "tests.unit.qtoggleserver.mock.peripherals.MockPeripheral",
    "driver_display_name": "MockPeripheral",
    "params": {"dummy_param": "dummy_value2"},
    "name": "peripheral2",
    "display_name": "",
    "id": "peripheral2",
    "enabled": False,
    "force_enabled": None,
    "online": False,
    "error": None,
    "profile_id": None,
    "ports": [],
}

MOCK_PERIPHERAL3_DATA = {
    "driver": "tests.unit.qtoggleserver.mock.peripherals.MockPeripheral",
    "driver_display_name": "MockPeripheral",
    "params": {"dummy_param": "dummy_value3"},
    "name": "peripheral3",
    "display_name": "",
    "id": "peripheral3",
    "enabled": False,
    "force_enabled": None,
    "online": False,
    "error": None,
    "profile_id": None,
    "ports": [],
}


def _driver_args(payload: dict) -> dict:
    """The args a payload is added with: the output-only fields of `to_json()` never reach the driver."""
    output_only = ("id", "driver_display_name", "enabled", "online", "error", "ports")
    return {k: v for k, v in payload.items() if k not in output_only}


class TestGetPeripherals:
    async def test_ok(self, mock_api_request_maker, mock_peripheral1, mock_peripheral2):
        request = mock_api_request_maker("GET", "/api/peripherals", access_level=core_api.ACCESS_LEVEL_ADMIN)
        result = await peripherals_api_funcs.get_peripherals(request)
        assert result == [MOCK_PERIPHERAL1_DATA, MOCK_PERIPHERAL2_DATA]

    async def test_normal_user_permissions(self, mock_api_request_maker, mock_peripheral1, mock_peripheral2):
        request = mock_api_request_maker("GET", "/api/peripherals", access_level=core_api.ACCESS_LEVEL_NORMAL)
        with pytest.raises(core_api.APIError, match="forbidden") as e:
            await peripherals_api_funcs.get_peripherals(request)
        assert e.value.status == 403

    async def test_viewonly_user_permissions(self, mock_api_request_maker, mock_peripheral1, mock_peripheral2):
        request = mock_api_request_maker("GET", "/api/peripherals", access_level=core_api.ACCESS_LEVEL_VIEWONLY)
        with pytest.raises(core_api.APIError, match="forbidden") as e:
            await peripherals_api_funcs.get_peripherals(request)
        assert e.value.status == 403

    async def test_anonymous_user_permissions(self, mock_api_request_maker, mock_peripheral1, mock_peripheral2):
        request = mock_api_request_maker("GET", "/api/peripherals", access_level=core_api.ACCESS_LEVEL_NONE)
        with pytest.raises(core_api.APIError, match="authentication-required") as e:
            await peripherals_api_funcs.get_peripherals(request)
        assert e.value.status == 401


class TestPostPeripherals:
    async def test_ok_with_name(self, mock_api_request_maker, mock_peripheral1, mocker):
        mock_peripheral2 = make_mock_peripheral(
            name=MOCK_PERIPHERAL2_DATA["name"],
            params=MOCK_PERIPHERAL2_DATA["params"],
        )

        payload = MOCK_PERIPHERAL2_DATA.copy()
        payload.pop("id")
        request = mock_api_request_maker("POST", "/api/peripherals", access_level=core_api.ACCESS_LEVEL_ADMIN)

        spy_add = mocker.patch("qtoggleserver.peripherals.add", return_value=mock_peripheral2)
        spy_init_ports = mocker.patch.object(mock_peripheral2, "init_ports")
        result = await peripherals_api_funcs.post_peripherals(request, payload)

        spy_add.assert_called_once_with(_driver_args(payload))
        spy_init_ports.assert_called_once_with(refuse_duplicates=True, before_load=mocker.ANY)

        assert result == MOCK_PERIPHERAL2_DATA

    async def test_ok_no_name(self, mock_api_request_maker, mock_peripheral1, mocker):
        mock_peripheral2 = make_mock_peripheral(params=MOCK_PERIPHERAL2_DATA["params"])

        payload = MOCK_PERIPHERAL2_DATA.copy()
        payload.pop("name")
        payload.pop("id")
        request = mock_api_request_maker("POST", "/api/peripherals", access_level=core_api.ACCESS_LEVEL_ADMIN)

        spy_add = mocker.patch("qtoggleserver.peripherals.add", return_value=mock_peripheral2)
        spy_init_ports = mocker.patch.object(mock_peripheral2, "init_ports")
        result = await peripherals_api_funcs.post_peripherals(request, payload)

        spy_add.assert_called_once_with(_driver_args(payload))
        spy_init_ports.assert_called_once_with(refuse_duplicates=True, before_load=mocker.ANY)

        assert result.pop("id")
        assert result == dict(payload, name=None, enabled=False, force_enabled=None, online=False)

    async def test_no_such_driver(self, mock_api_request_maker, mock_peripheral1):
        payload = MOCK_PERIPHERAL2_DATA.copy()
        payload["driver"] = "does.not.exist"
        request = mock_api_request_maker("POST", "/api/peripherals", access_level=core_api.ACCESS_LEVEL_ADMIN)

        with pytest.raises(core_api.APIError, match="no-such-driver") as e:
            await peripherals_api_funcs.post_peripherals(request, payload)
        assert e.value.status == 404

    async def test_reserved_param(self, mock_api_request_maker, mock_persist_driver):
        payload = {"driver": MOCK_PERIPHERAL2_DATA["driver"], "params": {"dummy_param": "v", "name": "x"}}
        request = mock_api_request_maker("POST", "/api/peripherals", access_level=core_api.ACCESS_LEVEL_ADMIN)

        with pytest.raises(core_api.APIError, match="invalid-field") as e:
            await peripherals_api_funcs.post_peripherals(request, payload)
        assert e.value.status == 400
        assert e.value.params == {"field": "params.name"}

    async def test_duplicate_peripheral(self, mock_api_request_maker, mock_peripheral1):
        payload = MOCK_PERIPHERAL1_DATA.copy()
        request = mock_api_request_maker("POST", "/api/peripherals", access_level=core_api.ACCESS_LEVEL_ADMIN)

        with pytest.raises(core_api.APIError, match="duplicate-peripheral") as e:
            await peripherals_api_funcs.post_peripherals(request, payload)
        assert e.value.status == 400

    async def test_invalid_name(self, mock_api_request_maker, mock_peripheral1):
        payload = MOCK_PERIPHERAL2_DATA.copy()
        payload["name"] = "bad name"
        request = mock_api_request_maker("POST", "/api/peripherals", access_level=core_api.ACCESS_LEVEL_ADMIN)

        with pytest.raises(core_api.APIError, match="invalid-field") as e:
            await peripherals_api_funcs.post_peripherals(request, payload)
        assert e.value.status == 400
        assert e.value.params == {"field": "name"}

    async def test_display_name_must_be_string(self, mock_api_request_maker, mock_peripheral1):
        payload = MOCK_PERIPHERAL2_DATA.copy()
        payload["display_name"] = None
        request = mock_api_request_maker("POST", "/api/peripherals", access_level=core_api.ACCESS_LEVEL_ADMIN)

        with pytest.raises(core_api.APIError, match="invalid-field") as e:
            await peripherals_api_funcs.post_peripherals(request, payload)
        assert e.value.status == 400

    async def test_init_ports_failure_removes_peripheral_and_triggers_remove_event(
        self, mock_api_request_maker, mock_peripheral1, mocker
    ):
        mock_peripheral2 = make_mock_peripheral(
            name=MOCK_PERIPHERAL2_DATA["name"],
            params=MOCK_PERIPHERAL2_DATA["params"],
        )
        payload = MOCK_PERIPHERAL2_DATA.copy()
        request = mock_api_request_maker("POST", "/api/peripherals", access_level=core_api.ACCESS_LEVEL_ADMIN)

        async def init_ports(refuse_duplicates, before_load):
            await before_load()
            raise RuntimeError("init failed")

        mocker.patch("qtoggleserver.peripherals.add", return_value=mock_peripheral2)
        mocker.patch.object(mock_peripheral2, "init_ports", side_effect=init_ports)
        spy_remove = mocker.patch("qtoggleserver.peripherals.remove")
        spy_trigger_add = mocker.patch.object(mock_peripheral2, "trigger_add")
        spy_trigger_remove = mocker.patch.object(mock_peripheral2, "trigger_remove")

        with pytest.raises(core_api.APIError, match="invalid-request") as e:
            await peripherals_api_funcs.post_peripherals(request, payload)

        assert e.value.status == 400
        spy_trigger_add.assert_called_once_with()
        spy_remove.assert_called_once_with(mock_peripheral2.get_id())
        spy_trigger_remove.assert_called_once_with()

    async def test_ok_with_display_name(self, mock_api_request_maker, mock_peripheral1, mocker):
        mock_peripheral2 = make_mock_peripheral(
            name=MOCK_PERIPHERAL2_DATA["name"],
            display_name="Peripheral Two",
            params=MOCK_PERIPHERAL2_DATA["params"],
        )
        payload = {
            **MOCK_PERIPHERAL2_DATA,
            "display_name": "Peripheral Two",
        }
        request = mock_api_request_maker("POST", "/api/peripherals", access_level=core_api.ACCESS_LEVEL_ADMIN)

        spy_add = mocker.patch("qtoggleserver.peripherals.add", return_value=mock_peripheral2)
        spy_init_ports = mocker.patch.object(mock_peripheral2, "init_ports")
        result = await peripherals_api_funcs.post_peripherals(request, payload)

        spy_add.assert_called_once_with(_driver_args(payload))
        spy_init_ports.assert_called_once_with(refuse_duplicates=True, before_load=mocker.ANY)
        assert result["display_name"] == "Peripheral Two"

    async def test_normal_user_permissions(self, mock_api_request_maker, mock_peripheral1):
        payload = MOCK_PERIPHERAL2_DATA.copy()
        request = mock_api_request_maker("POST", "/api/peripherals", access_level=core_api.ACCESS_LEVEL_NORMAL)

        with pytest.raises(core_api.APIError, match="forbidden") as e:
            await peripherals_api_funcs.post_peripherals(request, payload)
        assert e.value.status == 403

    async def test_viewonly_user_permissions(self, mock_api_request_maker, mock_peripheral1):
        payload = MOCK_PERIPHERAL2_DATA.copy()
        request = mock_api_request_maker("POST", "/api/peripherals", access_level=core_api.ACCESS_LEVEL_VIEWONLY)

        with pytest.raises(core_api.APIError, match="forbidden") as e:
            await peripherals_api_funcs.post_peripherals(request, payload)
        assert e.value.status == 403

    async def test_anonymous_user_permissions(self, mock_api_request_maker, mock_peripheral1):
        payload = MOCK_PERIPHERAL2_DATA.copy()
        request = mock_api_request_maker("POST", "/api/peripherals", access_level=core_api.ACCESS_LEVEL_NONE)

        with pytest.raises(core_api.APIError, match="authentication-required") as e:
            await peripherals_api_funcs.post_peripherals(request, payload)
        assert e.value.status == 401


class TestDeletePeripheral:
    async def test_ok(self, mock_api_request_maker, mock_peripheral1, mocker):
        request = mock_api_request_maker(
            "DELETE", f"/api/peripherals/{mock_peripheral1.get_id()}", access_level=core_api.ACCESS_LEVEL_ADMIN
        )
        spy_cleanup_ports = mocker.patch.object(mock_peripheral1, "cleanup_ports")
        spy_remove = mocker.patch("qtoggleserver.peripherals.remove")
        spy_trigger_remove = mocker.patch.object(mock_peripheral1, "trigger_remove")
        result = await peripherals_api_funcs.delete_peripheral(request, mock_peripheral1.get_id())

        spy_cleanup_ports.assert_called_once_with(persisted_data=True)
        spy_remove.assert_called_once_with(mock_peripheral1.get_id(), persisted_data=True)
        spy_trigger_remove.assert_called_once_with()
        assert result is None

    async def test_normal_user_permissions(self, mock_api_request_maker, mock_peripheral1):
        request = mock_api_request_maker(
            "DELETE", f"/api/peripherals/{mock_peripheral1.get_id()}", access_level=core_api.ACCESS_LEVEL_NORMAL
        )
        with pytest.raises(core_api.APIError, match="forbidden") as e:
            await peripherals_api_funcs.delete_peripheral(request, mock_peripheral1.get_id())
        assert e.value.status == 403

    async def test_viewonly_user_permissions(self, mock_api_request_maker, mock_peripheral1):
        request = mock_api_request_maker(
            "DELETE", f"/api/peripherals/{mock_peripheral1.get_id()}", access_level=core_api.ACCESS_LEVEL_VIEWONLY
        )
        with pytest.raises(core_api.APIError, match="forbidden") as e:
            await peripherals_api_funcs.delete_peripheral(request, mock_peripheral1.get_id())
        assert e.value.status == 403

    async def test_anonymous_user_permissions(self, mock_api_request_maker, mock_peripheral1):
        request = mock_api_request_maker(
            "DELETE", f"/api/peripherals/{mock_peripheral1.get_id()}", access_level=core_api.ACCESS_LEVEL_NONE
        )
        with pytest.raises(core_api.APIError, match="authentication-required") as e:
            await peripherals_api_funcs.delete_peripheral(request, mock_peripheral1.get_id())
        assert e.value.status == 401


class TestPatchPeripheral:
    async def test_ok(self, mock_api_request_maker, mock_peripheral1, mocker):
        mock_peripheral2 = make_mock_peripheral(
            name=MOCK_PERIPHERAL2_DATA["name"],
            params=MOCK_PERIPHERAL2_DATA["params"],
        )
        payload = MOCK_PERIPHERAL2_DATA.copy()

        request = mock_api_request_maker(
            "PATCH", f"/api/peripherals/{mock_peripheral1.get_id()}", access_level=core_api.ACCESS_LEVEL_ADMIN
        )
        spy_cleanup_ports = mocker.patch.object(mock_peripheral1, "cleanup_ports")
        spy_replace = mocker.patch("qtoggleserver.peripherals.manager.replace", return_value=mock_peripheral2)
        spy_init_ports = mocker.patch.object(mock_peripheral2, "init_ports")
        spy_trigger_update = mocker.patch.object(mock_peripheral2, "trigger_update")

        result = await peripherals_api_funcs.patch_peripheral(request, mock_peripheral1.get_id(), payload)

        spy_cleanup_ports.assert_called_once_with(persisted_data=False, trigger_event=False)
        spy_replace.assert_called_once_with("peripheral1", _driver_args(payload))
        spy_init_ports.assert_called_once_with(refuse_duplicates=True, replace_events=mocker.ANY)
        spy_trigger_update.assert_called_once_with()
        assert result == MOCK_PERIPHERAL2_DATA

    async def test_preserves_persisted_data(self, mock_api_request_maker, mock_peripheral1, mocker):
        # The ports are only taken down, since they come back with the new peripheral
        payload = MOCK_PERIPHERAL1_DATA.copy()
        # Change params to trigger structural change path
        payload["params"] = {"dummy_param": "new_value"}

        request = mock_api_request_maker(
            "PATCH", f"/api/peripherals/{mock_peripheral1.get_id()}", access_level=core_api.ACCESS_LEVEL_ADMIN
        )
        spy_cleanup_ports = mocker.patch.object(mock_peripheral1, "cleanup_ports")
        spy_replace = mocker.patch("qtoggleserver.peripherals.manager.replace", return_value=mock_peripheral1)
        mocker.patch.object(mock_peripheral1, "init_ports")

        await peripherals_api_funcs.patch_peripheral(request, mock_peripheral1.get_id(), payload)

        spy_cleanup_ports.assert_called_once_with(persisted_data=False, trigger_event=False)
        spy_replace.assert_called_once()

    async def test_display_name_change_no_removal(self, mock_api_request_maker, mock_peripheral1, mocker):
        # Changing display_name should not trigger removal/re-add but should persist changes
        payload = {
            "driver": mock_peripheral1.get_driver(),
            "display_name": "New Display Name",
        }

        request = mock_api_request_maker(
            "PATCH", f"/api/peripherals/{mock_peripheral1.get_id()}", access_level=core_api.ACCESS_LEVEL_ADMIN
        )
        spy_cleanup_ports = mocker.patch.object(mock_peripheral1, "cleanup_ports")
        spy_remove = mocker.patch("qtoggleserver.peripherals.remove")
        spy_update = mocker.patch("qtoggleserver.peripherals.update")
        spy_trigger_update = mocker.patch.object(mock_peripheral1, "trigger_update")

        result = await peripherals_api_funcs.patch_peripheral(request, mock_peripheral1.get_id(), payload)

        # cleanup_ports and remove should NOT be called
        spy_cleanup_ports.assert_not_called()
        spy_remove.assert_not_called()
        # But update should be called to persist changes
        spy_update.assert_called_once_with(mock_peripheral1)
        # And trigger_update should be called
        spy_trigger_update.assert_called_once()
        # And display_name should be updated
        assert result["display_name"] == "New Display Name"

    async def test_force_enabled_change_triggers_removal(self, mock_api_request_maker, mock_peripheral1, mocker):
        # Changing force_enabled should trigger removal/re-add (structural change)
        payload = {
            "driver": mock_peripheral1.get_driver(),
            "force_enabled": True,
        }

        request = mock_api_request_maker(
            "PATCH", f"/api/peripherals/{mock_peripheral1.get_id()}", access_level=core_api.ACCESS_LEVEL_ADMIN
        )
        spy_cleanup_ports = mocker.patch.object(mock_peripheral1, "cleanup_ports")
        spy_replace = mocker.patch("qtoggleserver.peripherals.manager.replace", return_value=mock_peripheral1)
        mocker.patch.object(mock_peripheral1, "init_ports")

        await peripherals_api_funcs.patch_peripheral(request, mock_peripheral1.get_id(), payload)

        # cleanup_ports and replace MUST be called because force_enabled is structural
        spy_cleanup_ports.assert_called_once_with(persisted_data=False, trigger_event=False)
        spy_replace.assert_called_once()

    async def test_driver_change_triggers_removal(self, mock_api_request_maker, mock_peripheral1, mocker):
        # Changing driver should trigger removal/re-add (structural change)
        payload = {
            "driver": "different.driver.class",
        }

        request = mock_api_request_maker(
            "PATCH", f"/api/peripherals/{mock_peripheral1.get_id()}", access_level=core_api.ACCESS_LEVEL_ADMIN
        )
        mocker.patch("qtoggleserver.peripherals.check_params")
        spy_cleanup_ports = mocker.patch.object(mock_peripheral1, "cleanup_ports")
        spy_replace = mocker.patch("qtoggleserver.peripherals.manager.replace", return_value=mock_peripheral1)
        mocker.patch.object(mock_peripheral1, "init_ports")

        await peripherals_api_funcs.patch_peripheral(request, mock_peripheral1.get_id(), payload)

        # cleanup_ports and replace MUST be called because driver is structural
        spy_cleanup_ports.assert_called_once_with(persisted_data=False, trigger_event=False)
        spy_replace.assert_called_once()

    async def test_no_such_peripheral(self, mock_api_request_maker, mock_peripheral1):
        payload = MOCK_PERIPHERAL2_DATA.copy()
        request = mock_api_request_maker(
            "PATCH", "/api/peripherals/nonexistent", access_level=core_api.ACCESS_LEVEL_ADMIN
        )
        with pytest.raises(core_api.APIError, match="no-such-peripheral") as e:
            await peripherals_api_funcs.patch_peripheral(request, "nonexistent", payload)
        assert e.value.status == 404

    async def test_no_such_driver(self, mock_api_request_maker, mock_peripheral1, mocker):
        payload = MOCK_PERIPHERAL2_DATA.copy()
        payload["driver"] = "does.not.exist"
        request = mock_api_request_maker(
            "PATCH", f"/api/peripherals/{mock_peripheral1.get_id()}", access_level=core_api.ACCESS_LEVEL_ADMIN
        )
        mocker.patch.object(mock_peripheral1, "cleanup_ports")
        mocker.patch("qtoggleserver.peripherals.manager.replace", side_effect=DriverLoadError("does.not.exist"))
        with pytest.raises(core_api.APIError, match="no-such-driver") as e:
            await peripherals_api_funcs.patch_peripheral(request, mock_peripheral1.get_id(), payload)
        assert e.value.status == 404

    async def test_failure_restores_old_peripheral(self, mock_api_request_maker, mock_peripheral1, mocker):
        payload = MOCK_PERIPHERAL2_DATA.copy()
        mocker.patch.object(MockPeripheral, "handle_init", side_effect=[RuntimeError("broken"), None])
        spy_init_ports = mocker.patch.object(MockPeripheral, "init_ports")
        request = mock_api_request_maker(
            "PATCH", "/api/peripherals/peripheral1", access_level=core_api.ACCESS_LEVEL_ADMIN
        )

        with pytest.raises(core_api.APIError, match="invalid-request"):
            await peripherals_api_funcs.patch_peripheral(request, "peripheral1", payload)

        assert [p.to_json() for p in peripherals.get_all()] == [MOCK_PERIPHERAL1_DATA]
        spy_init_ports.assert_called_once()

    async def test_reserved_param_keeps_old_peripheral(self, mock_api_request_maker, mock_peripheral1):
        payload = {"driver": MOCK_PERIPHERAL1_DATA["driver"], "params": {"dummy_param": "new", "name": "x"}}
        request = mock_api_request_maker(
            "PATCH", "/api/peripherals/peripheral1", access_level=core_api.ACCESS_LEVEL_ADMIN
        )

        with pytest.raises(core_api.APIError, match="invalid-field") as e:
            await peripherals_api_funcs.patch_peripheral(request, "peripheral1", payload)
        assert e.value.params == {"field": "params.name"}
        assert peripherals.get("peripheral1").get_params() == MOCK_PERIPHERAL1_DATA["params"]

    async def test_init_ports_failure_disables_new_peripheral(self, mock_api_request_maker, mock_peripheral1, mocker):
        mock_peripheral2 = make_mock_peripheral(
            name=MOCK_PERIPHERAL2_DATA["name"],
            params=MOCK_PERIPHERAL2_DATA["params"],
        )
        payload = MOCK_PERIPHERAL2_DATA.copy()

        request = mock_api_request_maker(
            "PATCH", f"/api/peripherals/{mock_peripheral1.get_id()}", access_level=core_api.ACCESS_LEVEL_ADMIN
        )
        mocker.patch.object(mock_peripheral1, "cleanup_ports")
        spy_replace = mocker.patch("qtoggleserver.peripherals.manager.replace", return_value=mock_peripheral2)
        mocker.patch.object(mock_peripheral2, "init_ports", side_effect=Exception("init failed"))
        spy_set_force_enabled = mocker.patch.object(mock_peripheral2, "set_force_enabled")
        spy_disable = mocker.patch.object(mock_peripheral2, "disable")

        with pytest.raises(core_api.APIError, match="invalid-request") as e:
            await peripherals_api_funcs.patch_peripheral(request, mock_peripheral1.get_id(), payload)
        assert e.value.status == 400
        spy_replace.assert_called_once()
        spy_set_force_enabled.assert_called_once_with(False)
        spy_disable.assert_called_once_with()

    async def test_normal_user_permissions(self, mock_api_request_maker, mock_peripheral1):
        payload = MOCK_PERIPHERAL2_DATA.copy()
        request = mock_api_request_maker(
            "PATCH", f"/api/peripherals/{mock_peripheral1.get_id()}", access_level=core_api.ACCESS_LEVEL_NORMAL
        )
        with pytest.raises(core_api.APIError, match="forbidden") as e:
            await peripherals_api_funcs.patch_peripheral(request, mock_peripheral1.get_id(), payload)
        assert e.value.status == 403

    async def test_viewonly_user_permissions(self, mock_api_request_maker, mock_peripheral1):
        payload = MOCK_PERIPHERAL2_DATA.copy()
        request = mock_api_request_maker(
            "PATCH", f"/api/peripherals/{mock_peripheral1.get_id()}", access_level=core_api.ACCESS_LEVEL_VIEWONLY
        )
        with pytest.raises(core_api.APIError, match="forbidden") as e:
            await peripherals_api_funcs.patch_peripheral(request, mock_peripheral1.get_id(), payload)
        assert e.value.status == 403

    async def test_anonymous_user_permissions(self, mock_api_request_maker, mock_peripheral1):
        payload = MOCK_PERIPHERAL2_DATA.copy()
        request = mock_api_request_maker(
            "PATCH", f"/api/peripherals/{mock_peripheral1.get_id()}", access_level=core_api.ACCESS_LEVEL_NONE
        )
        with pytest.raises(core_api.APIError, match="authentication-required") as e:
            await peripherals_api_funcs.patch_peripheral(request, mock_peripheral1.get_id(), payload)
        assert e.value.status == 401


class TestRefusedChange:
    DRIVER = "tests.unit.qtoggleserver.mock.peripherals.MockPeripheral"

    @pytest.fixture(autouse=True)
    async def setup(self, mock_persist_driver, mock_api_request_maker):
        self.request = mock_api_request_maker("PATCH", "/", access_level=core_api.ACCESS_LEVEL_ADMIN)
        for name in ("p1", "p2"):
            args = {"driver": self.DRIVER, "name": name, "display_name": "Old", "params": {"dummy_param": "v"}}
            await peripherals_api_funcs.post_peripherals(self.request, args)
            await persist.replace("ports", f"{name}.id1", {"display_name": f"Port of {name}"})
        yield
        for p in list(peripherals.get_all()):
            await p.cleanup_ports(persisted_data=True)
            await peripherals.remove(p.get_id())

    async def test_used_name_keeps_the_ports_of_the_other(self):
        with pytest.raises(core_api.APIError, match="duplicate-peripheral"):
            await peripherals_api_funcs.patch_peripheral(self.request, "p1", {"driver": self.DRIVER, "name": "p2"})

        for name in ("p1", "p2"):
            assert (await persist.get("ports", f"{name}.id1"))["display_name"] == f"Port of {name}"

    @pytest.mark.parametrize("error", [OSError, asyncio.CancelledError])
    @pytest.mark.parametrize("step", ["cleanup", "replace"])
    async def test_failed_rename_leaves_no_data(self, mocker, step, error):
        """Should leave the saved data of all ports as it was, wherever the rename fails."""

        old_data = {"display_name": "Data of an old port"}
        await persist.replace("ports", "new.id2", old_data)
        await persist.replace("ports", "p1.id2", {"display_name": "Port 2 of p1"})
        before = sorted(await persist.query("ports"), key=lambda d: d["id"])
        p = peripherals.get("p1")

        if step == "cleanup":
            mocker.patch.object(p, "cleanup_ports", side_effect=error)
        else:
            mocker.patch.object(MockPeripheral, "handle_init", side_effect=[error, None])

        with pytest.raises(error):
            await peripherals.manager.rebuild(p, p.to_persisted() | {"name": "new"})
        mocker.stopall()

        after = sorted(await persist.query("ports"), key=lambda d: d["id"])
        assert [(d["id"], d["display_name"]) for d in after] == [(d["id"], d["display_name"]) for d in before]

    @pytest.mark.parametrize("fails", [False, True])
    async def test_rename_with_overlapping_ids(self, mocker, fails):
        """Should keep the data of each port, when the new id of one is the old id of another."""

        make_port_args = MockPeripheral.make_port_args

        async def make_dotted_port_args(p):
            return [a | {"id": id_} for a, id_ in zip(await make_port_args(p), ("b.x", "x"), strict=True)]

        mocker.patch.object(MockPeripheral, "make_port_args", make_dotted_port_args)
        args = {"driver": self.DRIVER, "name": "a.b", "params": {"dummy_param": "v"}}
        await peripherals_api_funcs.post_peripherals(self.request, args)
        p = peripherals.get("a.b")
        for port in p.get_ports():
            await port.set_attr("display_name", f"Port {port.get_initial_id()}")
            await port.save()

        if fails:
            mocker.patch.object(MockPeripheral, "handle_init", side_effect=[ValueError("refused"), None])
            with pytest.raises(ValueError):
                await peripherals.manager.rebuild(p, args | {"name": "a"})
        else:
            await peripherals.manager.rebuild(p, args | {"name": "a"})

        name = "a.b" if fails else "a"
        ports = peripherals.get(name).get_ports()
        assert {port.get_id() for port in ports} == {f"{name}.b.x", f"{name}.x"}
        for port in ports:
            assert await port.get_attr("display_name") == f"Port {port.get_initial_id()}"
            assert (await persist.get("ports", port.get_id()))["display_name"] == f"Port {port.get_initial_id()}"
        saved_ids = {d["id"] for d in await persist.query("ports")}
        assert saved_ids == {"p1.id1", "p2.id1", *(port.get_id() for port in ports)}

    async def test_display_name_stays(self, mocker):
        # It fails for the new peripheral, but not for the old one, which is put back
        mocker.patch.object(MockPeripheral, "handle_init", side_effect=[ValueError("refused"), None])
        change = {"driver": self.DRIVER, "display_name": "New", "params": {"dummy_param": "new"}}
        with pytest.raises(core_api.APIError, match="invalid-request"):
            await peripherals_api_funcs.patch_peripheral(self.request, "p1", change)

        assert peripherals.get("p1").get_display_name() == "Old"
        assert (await persist.get("peripherals", "p1"))["display_name"] == "Old"


class TestRename:
    """Should move the saved data of the ports, whether they are loaded or not."""

    DRIVER = MOCK_PERIPHERAL1_DATA["driver"]

    @pytest.fixture(autouse=True)
    async def setup(self, mock_persist_driver):
        mock_persist_driver.enable_samples_support()
        yield
        for p in list(peripherals.get_all()):
            await p.cleanup_ports(persisted_data=True)
            await peripherals.remove(p.get_id())

    async def add(self, name=None, **fields):
        p = await peripherals.add({"driver": self.DRIVER, "name": name, "params": {"dummy_param": "v"}, **fields})
        await p.init_ports()

        return p

    async def rename(self, p, new_name):
        return await peripherals.manager.rebuild(p, p.to_persisted() | {"id": p.get_id(), "name": new_name})

    async def get_names(self):
        return {d["id"]: d["display_name"] for d in await persist.query("ports") if d.get("display_name")}

    @pytest.mark.parametrize("old_name, new_name", [("p1", "p2"), (None, "p2"), ("p1", None), ("p1", "p1.x")])
    async def test_loaded_ports(self, old_name, new_name):
        old_prefix, new_prefix = (f"{n}." if n else "" for n in (old_name, new_name))
        p = await self.add(old_name)
        await persist.save_sample("value_history", f"{old_prefix}id1", 1000, 1.0)
        await p.get_port("id1").set_attr("display_name", "Pump")
        p.get_port("id1").save_asap()  # but not saved yet
        assert await self.get_names() == {}

        new_p = await self.rename(p, new_name)

        assert await new_p.get_port("id1").get_attr("display_name") == "Pump"
        assert await self.get_names() == {f"{new_prefix}id1": "Pump"}
        assert [d["oid"] for d in await persist.query("value_history")] == [f"{new_prefix}id1"]

    async def test_params_change(self):
        """Should keep changes that aren't saved yet, also when only the params change."""

        p = await self.add("p1")
        await p.get_port("id1").set_attr("display_name", "Pump")
        p.get_port("id1").save_asap()

        new_p = await peripherals.manager.rebuild(p, p.to_persisted() | {"id": "p1", "params": {"dummy_param": "new"}})

        assert await new_p.get_port("id1").get_attr("display_name") == "Pump"

    async def test_disabled(self):
        await persist.replace("ports", "p1.id1", {"display_name": "Pump"})
        p = await self.add("p1", force_enabled=False)
        assert p.get_ports() == []

        await self.rename(p, "p2")

        assert await self.get_names() == {"p2.id1": "Pump"}

    async def test_ports_of_others(self):
        """Should not touch ports with the same prefix that belong to others."""

        p = await self.add("p1")
        await self.add("p1.a")
        for id_ in ("p1.a.id1", "p1.virtual", "p10.id1", "p1.old"):
            await persist.replace("ports", id_, {"display_name": id_})
        port = await core_ports.load_one(MockNumberPort, {"port_id": "p1.virtual", "value": None})

        await self.rename(p, "p2")
        await port.remove(persisted_data=False)

        assert await self.get_names() == {n: n for n in ("p1.a.id1", "p1.virtual", "p10.id1")} | {"p2.old": "p1.old"}

    async def test_leftover_with_taken_id(self):
        """Should leave behind the data of a port that isn't loaded, if its new id is taken."""

        p = await self.add("p1")
        await persist.replace("ports", "p1.old", {"display_name": "Old"})
        await persist.replace("ports", "p2.old", {"display_name": "Virtual"})
        port = await core_ports.load_one(MockNumberPort, {"port_id": "p2.old", "value": None})

        await self.rename(p, "p2")
        await port.remove(persisted_data=False)

        assert await self.get_names() == {"p1.old": "Old", "p2.old": "Virtual"}

    async def test_unnamed_disabled(self, caplog):
        p = await self.add(force_enabled=False)
        await self.rename(p, "p2")

        assert "can't follow its new name" in caplog.text

    async def test_port_added_meanwhile(self, mocker, mock_persist_driver):
        """Should also remove a port that the driver adds while its peripheral is going away, and move its data."""

        p = await self.add("p1")
        await persist.replace("ports", "p1.new", {"display_name": "New"})

        async def handle_cleanup():
            await p.add_port({"driver": MockPeripheralPort, "id": "new"})

        mocker.patch.object(p, "handle_cleanup", handle_cleanup)
        new_p = await self.rename(p, "p2")

        assert new_p.get_force_enabled() is None
        assert core_ports.get("p1.new") is None
        assert (await self.get_names()) == {"p2.new": "New"}

    async def test_storage_failure(self, mocker):
        """Should keep the old data, and the new peripheral disabled."""

        p = await self.add("p1")
        await persist.replace("ports", "p1.id1", {"display_name": "Pump"})
        mocker.patch("qtoggleserver.persist.rename_samples", side_effect=OSError)
        with pytest.raises(OSError):
            await self.rename(p, "p2")

        assert (await self.get_names())["p1.id1"] == "Pump"
        assert peripherals.get("p2").get_force_enabled() is False

    @pytest.fixture
    def renames(self, mocker):
        """What the handlers of references are called with."""

        renames = []

        async def handler(r):
            renames.append(r)

        mocker.patch.object(core_references, "_handlers", [handler])

        return renames

    @pytest.mark.parametrize("old_name, new_name", [("p1", "p2"), (None, "p2"), ("p1", None)])
    async def test_references(self, renames, old_name, new_name):
        """Should replace the ids of the peripheral and of its ports at once."""

        p = await self.add(old_name)
        new_p = await self.rename(p, new_name)

        new_port_ids = {old.get_id(): new.get_id() for old, new in zip(p.get_ports(), new_p.get_ports(), strict=True)}
        assert renames == [core_references.Renames(new_port_ids, peripheral_ids={p.get_id(): new_p.get_id()})]
        assert p.get_id() != new_p.get_id()

    async def test_name_same_as_id(self, renames):
        """Should move the data of the ports, which get a prefix, although the id of the peripheral stays."""

        p = await self.add(id="p1")
        await p.get_port("id1").set_attr("display_name", "Pump")
        p.get_port("id1").save_asap()
        new_p = await self.rename(p, "p1")

        assert new_p.get_id() == "p1"
        assert await new_p.get_port("id1").get_attr("display_name") == "Pump"
        assert renames == [core_references.Renames({"id1": "p1.id1", "id2": "p1.id2"})]

    async def test_references_without_rename(self, renames):
        for name in ("p1", None):
            p = await self.add(name)
            await peripherals.manager.rebuild(p, p.to_persisted() | {"id": p.get_id(), "params": {"dummy_param": "w"}})

        assert renames == []

    async def test_references_after_storage_failure(self, renames, mocker):
        """Should replace only the id of the peripheral, since the ports keep their data under the old ids."""

        p = await self.add("p1")
        mocker.patch("qtoggleserver.core.ports.move_port_data", side_effect=OSError)
        with pytest.raises(OSError):
            await self.rename(p, "p2")

        assert renames == [core_references.Renames(peripheral_ids={"p1": "p2"})]


class TestPutPeripherals:
    async def test_ok(self, mock_api_request_maker, mock_peripheral1, mocker):
        mock_peripheral2 = make_mock_peripheral(
            name=MOCK_PERIPHERAL2_DATA["name"],
            params=MOCK_PERIPHERAL2_DATA["params"],
        )
        mock_peripheral3 = make_mock_peripheral(
            name=MOCK_PERIPHERAL3_DATA["name"],
            params=MOCK_PERIPHERAL3_DATA["params"],
        )
        payload2 = MOCK_PERIPHERAL2_DATA.copy()
        payload3 = MOCK_PERIPHERAL3_DATA.copy()

        request = mock_api_request_maker("PUT", "/api/peripherals", access_level=core_api.ACCESS_LEVEL_ADMIN)
        spy_cleanup_ports = mocker.patch.object(mock_peripheral1, "cleanup_ports")
        spy_remove = mocker.patch("qtoggleserver.peripherals.remove")
        spy_add = mocker.patch("qtoggleserver.peripherals.restore", side_effect=[mock_peripheral2, mock_peripheral3])
        spy_init_ports2 = mocker.patch.object(mock_peripheral2, "init_ports")
        spy_init_ports3 = mocker.patch.object(mock_peripheral3, "init_ports")
        spy_trigger_remove = mocker.patch.object(mock_peripheral1, "trigger_remove")
        spy_trigger_add2 = mocker.patch.object(mock_peripheral2, "trigger_add")
        spy_trigger_add3 = mocker.patch.object(mock_peripheral3, "trigger_add")

        result = await peripherals_api_funcs.put_peripherals(request, [payload2, payload3])

        spy_cleanup_ports.assert_called_once_with(persisted_data=True)
        spy_remove.assert_called_once_with(mock_peripheral1.get_id(), persisted_data=True)
        spy_add.assert_has_calls(
            [mocker.call(_driver_args(payload) | {"id": payload["id"]}, {}) for payload in (payload2, payload3)]
        )
        spy_init_ports2.assert_called_once_with()
        spy_init_ports3.assert_called_once_with()
        spy_trigger_remove.assert_called_once_with()
        spy_trigger_add2.assert_called_once_with()
        spy_trigger_add3.assert_called_once_with()

        assert result is None

    async def test_update_after_ports_init(self, mock_api_request_maker, mock_peripheral1, mocker):
        mock_peripheral2 = make_mock_peripheral(
            name=MOCK_PERIPHERAL2_DATA["name"],
            params=MOCK_PERIPHERAL2_DATA["params"],
        )
        payload2 = MOCK_PERIPHERAL2_DATA | {"ports": ["peripheral2.id1"]}

        request = mock_api_request_maker("PUT", "/api/peripherals", access_level=core_api.ACCESS_LEVEL_ADMIN)
        mocker.patch.object(mock_peripheral1, "cleanup_ports")
        mocker.patch("qtoggleserver.peripherals.remove")
        spy_add = mocker.patch("qtoggleserver.peripherals.restore", return_value=mock_peripheral2)
        manager = mocker.MagicMock()
        manager.attach_mock(mocker.patch.object(mock_peripheral2, "trigger_add"), "trigger_add")
        manager.attach_mock(mocker.patch.object(mock_peripheral2, "init_ports"), "init_ports")
        manager.attach_mock(mocker.patch.object(mock_peripheral2, "trigger_update"), "trigger_update")

        await peripherals_api_funcs.put_peripherals(request, [payload2])

        # A backup holds the port ids, which some drivers would take for their own `ports` param
        assert "ports" not in spy_add.call_args[0][0]
        assert manager.mock_calls == [mocker.call.trigger_add(), mocker.call.init_ports(), mocker.call.trigger_update()]

    async def test_init_ports_failure_disables_failing_peripheral(
        self, mock_api_request_maker, mock_peripheral1, mocker
    ):
        failing_peripheral = make_mock_peripheral(
            name=MOCK_PERIPHERAL2_DATA["name"],
            params=MOCK_PERIPHERAL2_DATA["params"],
        )
        healthy_peripheral = make_mock_peripheral(
            name=MOCK_PERIPHERAL3_DATA["name"],
            params=MOCK_PERIPHERAL3_DATA["params"],
        )
        payload2 = MOCK_PERIPHERAL2_DATA.copy()
        payload3 = MOCK_PERIPHERAL3_DATA.copy()

        request = mock_api_request_maker("PUT", "/api/peripherals", access_level=core_api.ACCESS_LEVEL_ADMIN)
        mocker.patch.object(mock_peripheral1, "cleanup_ports")
        mocker.patch("qtoggleserver.peripherals.remove")
        mocker.patch("qtoggleserver.peripherals.restore", side_effect=[failing_peripheral, healthy_peripheral])
        mocker.patch.object(failing_peripheral, "init_ports", side_effect=Exception("init failed"))
        spy_init_ports_healthy = mocker.patch.object(healthy_peripheral, "init_ports")
        spy_set_force_enabled = mocker.patch.object(failing_peripheral, "set_force_enabled")
        spy_disable = mocker.patch.object(failing_peripheral, "disable")

        result = await peripherals_api_funcs.put_peripherals(request, [payload2, payload3])

        spy_set_force_enabled.assert_called_once_with(False)
        spy_disable.assert_called_once_with()
        spy_init_ports_healthy.assert_called_once_with()
        assert result is None

    async def test_normal_user_permissions(self, mock_api_request_maker, mock_peripheral1):
        request = mock_api_request_maker("PUT", "/api/peripherals", access_level=core_api.ACCESS_LEVEL_NORMAL)
        with pytest.raises(core_api.APIError, match="forbidden") as e:
            await peripherals_api_funcs.put_peripherals(request, [])
        assert e.value.status == 403

    async def test_viewonly_user_permissions(self, mock_api_request_maker, mock_peripheral1):
        request = mock_api_request_maker("PUT", "/api/peripherals", access_level=core_api.ACCESS_LEVEL_VIEWONLY)
        with pytest.raises(core_api.APIError, match="forbidden") as e:
            await peripherals_api_funcs.put_peripherals(request, [])
        assert e.value.status == 403

    async def test_anonymous_user_permissions(self, mock_api_request_maker, mock_peripheral1):
        request = mock_api_request_maker("PUT", "/api/peripherals", access_level=core_api.ACCESS_LEVEL_NONE)
        with pytest.raises(core_api.APIError, match="authentication-required") as e:
            await peripherals_api_funcs.put_peripherals(request, [])
        assert e.value.status == 401


class TestPeripheralSlaveNameClash:
    """Test that a peripheral cannot take a slave's name. A named peripheral calls its ports `<name>.<port id>`,
    and that prefix is reserved for the slave's own ports."""

    @pytest.fixture
    async def slave_peripheral2(self, mocker):
        mocker.patch.dict("qtoggleserver.slaves.devices._slaves_by_name", {}, clear=True)
        slave = Slave(
            name=MOCK_PERIPHERAL2_DATA["name"],
            scheme="http",
            host="192.168.1.2",
            port=80,
            path="",
            admin_password="",
        )
        slaves_devices._slaves_by_name[slave.get_name()] = slave
        port_prefixes.reserve(slave.get_name(), slave)

        return slave

    async def test_post_refused(self, slave_peripheral2, mock_api_request_maker, mock_peripheral1):
        payload = MOCK_PERIPHERAL2_DATA.copy()
        request = mock_api_request_maker("POST", "/api/peripherals", access_level=core_api.ACCESS_LEVEL_ADMIN)

        with pytest.raises(core_api.APIError, match="reserved-prefix") as e:
            await peripherals_api_funcs.post_peripherals(request, payload)
        assert e.value.status == 400

    async def test_post_dotted_name_refused(self, slave_peripheral2, mock_api_request_maker, mock_peripheral1):
        """Test that a dotted name is refused when its first part is a slave's name."""
        payload = MOCK_PERIPHERAL2_DATA.copy()
        payload["name"] = f"{MOCK_PERIPHERAL2_DATA['name']}.extra"
        request = mock_api_request_maker("POST", "/api/peripherals", access_level=core_api.ACCESS_LEVEL_ADMIN)

        with pytest.raises(core_api.APIError, match="reserved-prefix"):
            await peripherals_api_funcs.post_peripherals(request, payload)

    async def test_rename_refused(self, slave_peripheral2, mock_api_request_maker, mock_peripheral1):
        payload = MOCK_PERIPHERAL2_DATA.copy()
        request = mock_api_request_maker(
            "PATCH", f"/api/peripherals/{mock_peripheral1.get_id()}", access_level=core_api.ACCESS_LEVEL_ADMIN
        )

        with pytest.raises(core_api.APIError, match="reserved-prefix") as e:
            await peripherals_api_funcs.patch_peripheral(request, mock_peripheral1.get_id(), payload)
        assert e.value.status == 400

        # The refusal must come before the peripheral is torn down for the re-add
        assert peripherals.get(mock_peripheral1.get_id()) is mock_peripheral1

    async def test_unrelated_name_allowed(self, slave_peripheral2, mock_api_request_maker, mock_peripheral1, mocker):
        payload = MOCK_PERIPHERAL3_DATA.copy()
        request = mock_api_request_maker("POST", "/api/peripherals", access_level=core_api.ACCESS_LEVEL_ADMIN)
        mocker.patch.object(MockPeripheral, "init_ports")

        result = await peripherals_api_funcs.post_peripherals(request, payload)

        assert result["name"] == MOCK_PERIPHERAL3_DATA["name"]
        await peripherals.remove(result["id"], persisted_data=True)

    async def test_restore_keeps_clashing_peripheral(self, slave_peripheral2, mock_api_request_maker, mocker):
        """Test that a backup written before the rule does not put a peripheral back into a slave's namespace."""
        payload2 = MOCK_PERIPHERAL2_DATA.copy()
        payload3 = MOCK_PERIPHERAL3_DATA.copy()
        request = mock_api_request_maker("PUT", "/api/peripherals", access_level=core_api.ACCESS_LEVEL_ADMIN)
        mocker.patch.object(MockPeripheral, "init_ports")

        await peripherals_api_funcs.put_peripherals(request, [payload2, payload3])

        # The clashing one can't run, but users see why; the rest of the restore goes on
        assert "slave" in peripherals.get(MOCK_PERIPHERAL2_DATA["id"]).get_error()
        await peripherals.remove(MOCK_PERIPHERAL2_DATA["id"], persisted_data=True)
        assert port_prefixes.get_owner(f"{MOCK_PERIPHERAL2_DATA['id']}.x") is slave_peripheral2
        assert peripherals.get(MOCK_PERIPHERAL3_DATA["id"]) is not None
        await peripherals.remove(MOCK_PERIPHERAL3_DATA["id"], persisted_data=True)


class TestPatchPeripheralPortEvents:
    """The events must say what happens to the old ports, whatever the outcome."""

    @pytest.fixture
    async def peripheral(self, mock_persist_driver):
        p = await peripherals.add({"driver": MOCK_PERIPHERAL1_DATA["driver"], "dummy_param": "v1", "name": "p1"})
        await p.init_ports()
        yield p
        for p in list(peripherals.get_all()):
            await p.cleanup_ports(persisted_data=True, trigger_event=False)
            await peripherals.remove(p.get_id())

    @pytest.fixture
    def port_events(self, mocker):
        events = []

        async def trigger(event) -> None:
            if isinstance(event, core_events.PortRemove):
                events.append(("remove", event.get_port().get_id(), event.is_permanent()))
            elif isinstance(event, core_events.PortAdd):
                events.append(("add", event.get_port().get_id()))
            elif isinstance(event, core_events.PortRename):
                assert event.get_id() not in {p.get_id() for p in core_ports.get_all()}
                events.append(("rename", event.get_id(), event.get_new_id()))
            elif isinstance(event, core_events.PortUpdate):
                events.append(("update", event.get_port().get_id()))

        mocker.patch("qtoggleserver.core.events.trigger", side_effect=trigger)
        return events

    async def patch(self, mock_api_request_maker, payload, peripheral_id="p1"):
        request = mock_api_request_maker(
            "PATCH", f"/api/peripherals/{peripheral_id}", access_level=core_api.ACCESS_LEVEL_ADMIN
        )
        payload = {"driver": MOCK_PERIPHERAL1_DATA["driver"], **payload}
        await peripherals_api_funcs.patch_peripheral(request, peripheral_id, payload)

    async def test_same_ids(self, peripheral, port_events, mock_api_request_maker):
        await self.patch(mock_api_request_maker, {"params": {"dummy_param": "v2"}})

        assert port_events == [
            ("remove", "p1.id1", False),
            ("remove", "p1.id2", False),
            ("add", "p1.id1"),
            ("add", "p1.id2"),
        ]

    async def test_unnamed_params_change(self, peripheral, port_events, mock_api_request_maker):
        # The peripheral id comes from its params and changes, but its ports have no prefix and keep their ids
        unnamed = await peripherals.add({"driver": MOCK_PERIPHERAL1_DATA["driver"], "dummy_param": "v1"})
        await unnamed.init_ports()
        port_events.clear()

        await self.patch(mock_api_request_maker, {"params": {"dummy_param": "v2"}}, unnamed.get_id())

        assert port_events == [("remove", "id1", False), ("remove", "id2", False), ("add", "id1"), ("add", "id2")]

    async def test_rename(self, peripheral, port_events, mock_api_request_maker):
        await self.patch(mock_api_request_maker, {"name": "p2"})

        assert port_events == [("rename", "p1.id1", "p2.id1"), ("rename", "p1.id2", "p2.id2")]

    async def test_rename_with_other_changes(self, peripheral, port_events, mock_api_request_maker, mocker):
        make_port_args = MockPeripheral.make_port_args

        class NamedPort(MockPeripheralPort):
            async def attr_get_display_name(self):
                return "Other"

        async def make_other_port_args(p):
            return [a | ({"driver": NamedPort} if a["id"] == "id2" else {}) for a in await make_port_args(p)]

        mocker.patch.object(MockPeripheral, "make_port_args", make_other_port_args)
        await self.patch(mock_api_request_maker, {"name": "p2"})

        assert port_events == [("rename", "p1.id1", "p2.id1"), ("rename", "p1.id2", "p2.id2"), ("update", "p2.id2")]

    async def test_rename_of_unloaded_ports(self, peripheral, port_events, mock_api_request_maker, mocker):
        """Should tell about ports that only have saved data, whether they come back with the rename or not."""

        for id_ in ("p1.gone", "p1.id2"):
            await persist.replace("ports", id_, {"display_name": "Old"})
        await peripheral.remove_port("id2")
        port_events.clear()
        await self.patch(mock_api_request_maker, {"name": "p2"})

        assert port_events == [
            ("rename", "p1.id1", "p2.id1"),
            ("rename", "p1.id2", "p2.id2"),
            ("add", "p2.id2"),
            ("rename", "p1.gone", "p2.gone"),
        ]

    async def test_rename_overlapping_ids(self, port_events, mock_persist_driver, mocker):
        """Should not send renames if two ports have the same id, one before and the other after."""

        make_port_args = MockPeripheral.make_port_args

        async def make_dotted_port_args(p):
            return [a | {"id": id_} for a, id_ in zip(await make_port_args(p), ("b.x", "x"), strict=True)]

        mocker.patch.object(MockPeripheral, "make_port_args", make_dotted_port_args)
        p = await peripherals.add({"driver": MOCK_PERIPHERAL1_DATA["driver"], "dummy_param": "v1", "name": "a.b"})
        await p.init_ports()
        port_events.clear()
        p = await peripherals.manager.rebuild(p, p.to_persisted() | {"name": "a"})
        await p.cleanup_ports(persisted_data=True, trigger_event=False)
        await peripherals.remove(p.get_id())

        assert sorted(port_events[:2]) == [("remove", "a.b.b.x", False), ("remove", "a.b.x", False)]
        assert port_events[2:4] == [("add", "a.b.x"), ("add", "a.x")]

    async def test_rename_move_failure(self, peripheral, port_events, mock_api_request_maker, mocker):
        mocker.patch("qtoggleserver.core.ports.move_port_data", side_effect=OSError)
        with pytest.raises(core_api.APIError, match="invalid-request"):
            await self.patch(mock_api_request_maker, {"name": "p2"})

        assert sorted(port_events) == [("remove", "p1.id1", False), ("remove", "p1.id2", False)]

    async def test_rename_rolled_back(self, peripheral, port_events, mock_api_request_maker, mocker):
        mocker.patch.object(MockPeripheral, "handle_init", side_effect=[RuntimeError("broken"), None])

        with pytest.raises(core_api.APIError, match="invalid-request"):
            await self.patch(mock_api_request_maker, {"name": "p2"})

        assert port_events == [
            ("remove", "p1.id1", False),
            ("remove", "p1.id2", False),
            ("add", "p1.id1"),
            ("add", "p1.id2"),
        ]
        assert peripherals.get("p1")

    async def test_rename_init_ports_failure(self, peripheral, port_events, mock_api_request_maker, mocker):
        mocker.patch.object(MockPeripheral, "init_ports", side_effect=Exception("init failed"))

        with pytest.raises(core_api.APIError, match="invalid-request"):
            await self.patch(mock_api_request_maker, {"name": "p2"})

        assert port_events == [
            ("rename", "p1.id1", "p2.id1"),
            ("remove", "p2.id1", False),
            ("rename", "p1.id2", "p2.id2"),
            ("remove", "p2.id2", False),
        ]
        assert peripherals.get("p2")


class TestPatchPeripheralInitPortsFailure:
    """When the new peripheral's ports fail, it still replaces the old one, also after a restart."""

    @pytest.fixture(autouse=True)
    async def cleanup(self, mock_persist_driver):
        yield
        for p in list(peripherals.get_all()):
            await p.cleanup_ports(persisted_data=True)
            await peripherals.remove(p.get_id())

    async def patch(self, mock_api_request_maker, mocker, p, payload):
        mocker.patch.object(MockPeripheral, "init_ports", side_effect=Exception("init failed"))
        request = mock_api_request_maker(
            "PATCH", f"/api/peripherals/{p.get_id()}", access_level=core_api.ACCESS_LEVEL_ADMIN
        )
        payload = {"driver": MOCK_PERIPHERAL1_DATA["driver"], **payload}
        with pytest.raises(core_api.APIError, match="invalid-request"):
            await peripherals_api_funcs.patch_peripheral(request, p.get_id(), payload)

    async def test_rename(self, mock_api_request_maker, mocker):
        p = await peripherals.add({"driver": MOCK_PERIPHERAL1_DATA["driver"], "dummy_param": "v1", "name": "p1"})
        await p.init_ports()
        await persist.replace(BasePort.PERSIST_COLLECTION, "p1.id1", {"id": "p1.id1", "tag": "t1"})

        await self.patch(mock_api_request_maker, mocker, p, {"name": "p2"})

        persisted = await persist.query("peripherals")
        assert [(d["id"], d["force_enabled"]) for d in persisted] == [("p2", False)]
        assert await persist.get(BasePort.PERSIST_COLLECTION, "p1.id1") is None
        record = await persist.get(BasePort.PERSIST_COLLECTION, "p2.id1")
        assert (record["tag"], [id_ for id_, _ in record["old_ids"]]) == ("t1", ["p1.id1"])

    async def test_unnamed_params_change(self, mock_api_request_maker, mocker):
        p = await peripherals.add({"driver": MOCK_PERIPHERAL1_DATA["driver"], "dummy_param": "v1"})
        await p.init_ports()

        await self.patch(mock_api_request_maker, mocker, p, {"params": {"dummy_param": "v2"}})

        persisted = await persist.query("peripherals")
        assert [(d["id"], d["params"], d["force_enabled"]) for d in persisted] == [
            (p.get_id(), {"dummy_param": "v2"}, False)
        ]

    async def test_same_id(self, mock_api_request_maker, mocker):
        p = await peripherals.add({"driver": MOCK_PERIPHERAL1_DATA["driver"], "dummy_param": "v1", "name": "p1"})
        await p.init_ports()

        await self.patch(mock_api_request_maker, mocker, p, {"params": {"dummy_param": "v2"}})

        persisted = await persist.query("peripherals")
        assert [(d["id"], d["params"], d["force_enabled"]) for d in persisted] == [("p1", {"dummy_param": "v2"}, False)]


class TestUnnamedPeripheralID:
    """The id of a peripheral without a name is random, and stays until it gets a name."""

    DRIVER = MOCK_PERIPHERAL1_DATA["driver"]

    @pytest.fixture(autouse=True)
    async def cleanup(self, mock_persist_driver):
        yield
        for p in list(peripherals.get_all()):
            await p.cleanup_ports(persisted_data=True)
            await peripherals.remove(p.get_id())

    @pytest.fixture
    async def peripheral(self):
        p = await peripherals.add({"driver": self.DRIVER, "params": {"dummy_param": "v1"}})
        await p.init_ports()
        return p

    @pytest.fixture
    def patch(self, mock_api_request_maker):
        async def patch(id_: str, **payload) -> dict:
            request = mock_api_request_maker(
                "PATCH", f"/api/peripherals/{id_}", access_level=core_api.ACCESS_LEVEL_ADMIN
            )
            return await peripherals_api_funcs.patch_peripheral(request, id_, {"driver": self.DRIVER, **payload})

        return patch

    async def saved_ids(self) -> list[str]:
        return [r["id"] for r in await persist.query("peripherals")]

    async def test_params_change_keeps_id(self, peripheral, patch):
        result = await patch(peripheral.get_id(), params={"dummy_param": "v2"})

        assert result["id"] == peripheral.get_id()
        assert result["params"] == {"dummy_param": "v2"}
        assert await self.saved_ids() == [peripheral.get_id()]

    async def test_failed_change_keeps_id(self, peripheral, patch):
        with pytest.raises(core_api.APIError, match="no-such-driver"):
            await patch(peripheral.get_id(), driver="does.not.exist")

        assert peripherals.get(peripheral.get_id()).get_params() == {"dummy_param": "v1"}
        assert await self.saved_ids() == [peripheral.get_id()]

    async def test_adding_and_removing_name(self, peripheral, patch):
        assert (await patch(peripheral.get_id(), name="p1"))["id"] == "p1"
        assert await self.saved_ids() == ["p1"]

        new_id = (await patch("p1", name=None))["id"]
        assert re.fullmatch("peripheral_[0-9a-f]{8}", new_id)
        assert await self.saved_ids() == [new_id]

    async def test_post_ignores_id(self, mock_api_request_maker):
        request = mock_api_request_maker("POST", "/api/peripherals", access_level=core_api.ACCESS_LEVEL_ADMIN)
        payload = {"driver": self.DRIVER, "id": "peripheral_00000000", "params": {"dummy_param": "v"}}
        result = await peripherals_api_funcs.post_peripherals(request, payload)

        assert result["id"] != "peripheral_00000000"

    async def test_restore_keeps_id(self, mock_api_request_maker, peripheral):
        request = mock_api_request_maker("PUT", "/api/peripherals", access_level=core_api.ACCESS_LEVEL_ADMIN)
        await peripherals_api_funcs.put_peripherals(request, [peripheral.to_json()])

        assert peripherals.get(peripheral.get_id()) not in (None, peripheral)
        assert await self.saved_ids() == [peripheral.get_id()]

    async def test_restore_backup_of_older_version(self, mock_api_request_maker, peripheral):
        """It marks peripherals from the config file as static. They are like any other now."""
        request = mock_api_request_maker("PUT", "/api/peripherals", access_level=core_api.ACCESS_LEVEL_ADMIN)
        backup = peripheral.to_json() | {"static": True}
        await peripherals_api_funcs.put_peripherals(request, [backup])

        assert [p.to_json() for p in peripherals.get_all()] == [peripheral.to_json()]

    async def test_restore_invalid_id(self, mock_api_request_maker, peripheral):
        request = mock_api_request_maker("PUT", "/api/peripherals", access_level=core_api.ACCESS_LEVEL_ADMIN)
        with pytest.raises(core_api.APIError, match="invalid-field"):
            await peripherals_api_funcs.put_peripherals(request, [peripheral.to_json() | {"id": "bad/id"}])

        assert peripherals.get(peripheral.get_id()) is peripheral


class TestCheckParams:
    """Wrong params are refused when a user sends them, but not when they were saved before."""

    WRONG_PARAMS = [
        ({"dummy_param": 5}, "invalid-field", "params.dummy_param"),
        ({}, "missing-field", "params.dummy_param"),
        ({"dummy_param": "v", "dumy": 1}, "invalid-field", "params.dumy"),
    ]

    @pytest.fixture(autouse=True)
    async def cleanup(self, mock_persist_driver):
        yield
        for p in list(peripherals.get_all()):
            await p.cleanup_ports(persisted_data=True, trigger_event=False)
            await peripherals.remove(p.get_id())

    @pytest.mark.parametrize("params, code, field", WRONG_PARAMS)
    async def test_post(self, mock_api_request_maker, params, code, field):
        request = mock_api_request_maker("POST", "/api/peripherals", access_level=core_api.ACCESS_LEVEL_ADMIN)

        with pytest.raises(core_api.APIError, match=code) as e:
            await peripherals_api_funcs.post_peripherals(
                request, {"driver": MOCK_PERIPHERAL1_DATA["driver"], "params": params}
            )

        assert (e.value.status, e.value.params) == (400, {"field": field})
        assert not peripherals.get_all()

    async def patch(self, mock_api_request_maker, payload):
        request = mock_api_request_maker("PATCH", "/api/peripherals/p1", access_level=core_api.ACCESS_LEVEL_ADMIN)
        payload = {"driver": MOCK_PERIPHERAL1_DATA["driver"], **payload}
        return await peripherals_api_funcs.patch_peripheral(request, "p1", payload)

    @pytest.mark.parametrize("params, code, field", WRONG_PARAMS)
    async def test_patch(self, mock_api_request_maker, params, code, field):
        p = await peripherals.add({"driver": MOCK_PERIPHERAL1_DATA["driver"], "dummy_param": "v", "name": "p1"})

        with pytest.raises(core_api.APIError, match=code) as e:
            await self.patch(mock_api_request_maker, {"params": params, "display_name": "New"})

        assert e.value.params == {"field": field}
        assert peripherals.get("p1") is p  # it wasn't even stopped
        assert p.get_display_name() == ""

    async def test_patch_other_field_with_wrong_saved_params(self, mock_api_request_maker):
        args = {"driver": MOCK_PERIPHERAL1_DATA["driver"], "params": {"dummy_param": 5}, "name": "p1"}
        await peripherals.add(args)

        result = await self.patch(mock_api_request_maker, {"name": "p2", "params": {"dummy_param": 5}})

        assert (result["name"], result["params"]) == ("p2", {"dummy_param": 5})

    async def test_put(self, mock_api_request_maker, caplog):
        request = mock_api_request_maker("PUT", "/api/peripherals", access_level=core_api.ACCESS_LEVEL_ADMIN)

        await peripherals_api_funcs.put_peripherals(
            request, [{"driver": MOCK_PERIPHERAL1_DATA["driver"], "params": {"dummy_param": 5}, "name": "p1"}]
        )

        assert peripherals.get("p1").get_params() == {"dummy_param": 5}
        assert "got wrong params: invalid param dummy_param" in caplog.text


class TestPortClash:
    """Peripherals without a name can have ports with the same ids."""

    DRIVER = f"{MockPeripheral.__module__}.MockPeripheral"
    ARGS = {"driver": DRIVER, "params": {"dummy_param": "v"}}

    @pytest.fixture(autouse=True)
    async def peripheral(self, mock_persist_driver):
        p = await peripherals.add(self.ARGS)
        await p.init_ports()
        yield p
        for p in list(peripherals.get_all()):
            await p.cleanup_ports(persisted_data=True, trigger_event=False)
            await peripherals.remove(p.get_id())

    @pytest.fixture
    def call(self, mock_api_request_maker):
        async def call(method, func, *args):
            request = mock_api_request_maker(method, "/api/peripherals", access_level=core_api.ACCESS_LEVEL_ADMIN)
            return await func(request, *args)

        return call

    async def test_post(self, call, peripheral, mocker):
        """Such a peripheral isn't added, and nobody hears about it."""
        spy_trigger = mocker.patch("qtoggleserver.core.events.trigger")

        with pytest.raises(core_api.APIError, match="duplicate-port") as e:
            await call("POST", peripherals_api_funcs.post_peripherals, self.ARGS)

        assert (e.value.status, e.value.params) == (400, {"id": "id1"})
        assert list(peripherals.get_all()) == [peripheral]
        assert core_ports.get("id1") is peripheral.get_port("id1")
        spy_trigger.assert_not_called()

    async def test_post_events(self, call, mocker):
        """The add event comes before all others, even if the peripheral changes while its ports load."""

        async def handle_enable(self) -> None:
            await self.trigger_update()

        mocker.patch.object(MockPeripheral, "handle_enable", handle_enable)
        spy_trigger = mocker.patch("qtoggleserver.core.events.trigger")

        args = self.ARGS | {"name": "p2", "force_enabled": True}
        await call("POST", peripherals_api_funcs.post_peripherals, args)
        await call("POST", peripherals_api_funcs.post_peripherals, args | {"name": "p3", "force_enabled": False})

        types = [c.args[0].get_type() for c in spy_trigger.call_args_list]
        assert types == [
            *("peripheral-add", "port-add", "port-add", "peripheral-update", "peripheral-update"),
            *("peripheral-add", "peripheral-update"),
        ]

    async def test_post_some(self, call, peripheral):
        """No port is left behind when only some of them clash."""
        await peripheral.remove_port("id1")

        with pytest.raises(core_api.APIError, match="duplicate-port") as e:
            await call("POST", peripherals_api_funcs.post_peripherals, self.ARGS)

        assert e.value.params == {"id": "id2"}
        assert core_ports.get("id1") is None

    async def test_rename(self, call, peripheral):
        """Losing its name would make the ports clash, so nothing changes, not even saved data."""
        await persist.replace("ports", "id1", {"id": "id1", "display_name": "Old"})
        await call("POST", peripherals_api_funcs.post_peripherals, self.ARGS | {"name": "p2"})
        await core_ports.get("p2.id1").save()

        with pytest.raises(core_api.APIError, match="duplicate-port") as e:
            await call("PATCH", peripherals_api_funcs.patch_peripheral, "p2", {"driver": self.DRIVER, "name": None})

        assert e.value.params == {"id": "id1"}
        assert [p.get_id() for p in peripherals.get("p2").get_ports()] == ["p2.id1", "p2.id2"]
        assert (await persist.get("ports", "id1"))["display_name"] == "Old"

    async def test_enable(self, call, peripheral):
        """A disabled one has no ports yet, so it can be added. It stays disabled until the clash is solved."""
        args = self.ARGS | {"force_enabled": False}
        p2 = await call("POST", peripherals_api_funcs.post_peripherals, args)

        async def patch(**params) -> dict:
            params = {"driver": self.DRIVER, "force_enabled": None} | params
            return await call("PATCH", peripherals_api_funcs.patch_peripheral, p2["id"], params)

        with pytest.raises(core_api.APIError, match="duplicate-port"):
            await patch()

        assert peripherals.get(p2["id"]).get_force_enabled() is False
        assert (await patch(name="p2"))["ports"] == ["p2.id1", "p2.id2"]


class TestSecrets:
    """Secrets are shown only to backups. A client that sends back a hidden one keeps it."""

    DRIVER = f"{MockPeripheral.__module__}.MockSecretPeripheral"
    PARAMS = {"password": "secret1", "pin": 1234, "auth": {"user": "u", "token": "secret2"}, "options": {"a": 1}}
    HIDDEN = {"password": "set", "pin": None, "auth": {"user": "u", "token": "set"}, "options": {"a": 1}}

    @pytest.fixture(autouse=True)
    async def peripheral(self, mock_persist_driver):
        yield await peripherals.add({"driver": self.DRIVER, "params": self.PARAMS, "name": "p1"})
        for p in list(peripherals.get_all()):
            await p.cleanup_ports(persisted_data=True, trigger_event=False)
            await peripherals.remove(p.get_id())

    @pytest.fixture
    def call(self, mock_api_request_maker):
        async def call(method, func, *args, **kwargs):
            level = core_api.ACCESS_LEVEL_ADMIN
            return await func(mock_api_request_maker(method, "/api/peripherals", access_level=level, **kwargs), *args)

        return call

    async def test_get(self, call):
        result = await call("GET", peripherals_api_funcs.get_peripherals)
        assert result[0]["params"] == self.HIDDEN

    async def test_get_for_backup(self, call):
        result = await call("GET", peripherals_api_funcs.get_peripherals, query={"secrets": "true"})
        assert result[0]["params"] == self.PARAMS

    async def test_event(self, peripheral):
        assert (await PeripheralUpdate(peripheral).make_params())["params"] == self.HIDDEN

    async def test_post(self, call):
        params = {"driver": self.DRIVER, "name": "p2", "params": self.PARAMS}
        result = await call("POST", peripherals_api_funcs.post_peripherals, params)

        assert result["params"] == self.HIDDEN
        assert peripherals.get("p2").get_params() == self.PARAMS

    async def test_copy(self, call, peripheral):
        """The hidden secrets of a copy come from the original, and are dropped when that isn't known."""
        copy = peripheral.to_json() | {"name": "p2", "copy_of": "p1"}
        copy["params"] = copy["params"] | {"auth": {"user": "u2", "token": "set"}}
        await call("POST", peripherals_api_funcs.post_peripherals, copy)
        await call("POST", peripherals_api_funcs.post_peripherals, peripheral.to_json() | {"name": "p3"})

        assert peripherals.get("p2").get_params() == self.PARAMS | {"auth": {"user": "u2", "token": "secret2"}}
        assert peripherals.get("p3").get_params() == {"pin": None, "auth": {"user": "u"}, "options": {"a": 1}}

    async def test_copy_of_unknown(self, call):
        with pytest.raises(core_api.APIError, match="no-such-peripheral"):
            params = {"driver": self.DRIVER, "name": "p2", "copy_of": "gone"}
            await call("POST", peripherals_api_funcs.post_peripherals, params)

    async def test_restore_hidden_elsewhere(self, call):
        backup = await call("GET", peripherals_api_funcs.get_peripherals)
        await peripherals.remove("p1")
        await call("PUT", peripherals_api_funcs.put_peripherals, backup)

        assert "password" not in peripherals.get("p1").get_params()

    async def patch(self, call, params):
        return await call("PATCH", peripherals_api_funcs.patch_peripheral, "p1", {"driver": self.DRIVER, **params})

    async def test_patch_unchanged(self, call, peripheral):
        """Hidden secrets are no change, so the peripheral isn't restarted."""

        await self.patch(call, {"params": self.HIDDEN, "display_name": "P"})

        assert peripherals.get("p1") is peripheral
        assert peripheral.get_params() == self.PARAMS

    async def test_patch_other_param(self, call):
        params = self.HIDDEN | {"options": {"a": 2}}
        result = await self.patch(call, {"params": params, "name": "p2"})

        assert result["params"] == params
        assert peripherals.get("p2").get_params() == self.PARAMS | {"options": {"a": 2}}

    async def test_patch_secrets(self, call):
        params = {"password": "new", "auth": {"user": "u"}}
        await self.patch(call, {"params": params})

        assert peripherals.get("p1").get_params() == params

    async def test_restore(self, call):
        backup = await call("GET", peripherals_api_funcs.get_peripherals, query={"secrets": "true"})
        await peripherals.remove("p1")
        await call("PUT", peripherals_api_funcs.put_peripherals, backup)

        assert peripherals.get("p1").get_params() == self.PARAMS

    async def test_restore_hidden(self, call):
        """A backup with hidden secrets keeps the ones that the device still has."""

        backup = await call("GET", peripherals_api_funcs.get_peripherals)
        await call("PUT", peripherals_api_funcs.put_peripherals, backup)

        assert peripherals.get("p1").get_params() == self.PARAMS


class TestUnavailable:
    """A peripheral whose driver is missing stays in the list, and in backups."""

    SAVED = {"id": "p1", "driver": "does.not.Exist", "name": "p1", "display_name": "P", "force_enabled": None}
    PARAMS = {"host": "h", "password": "secret"}

    @pytest.fixture(autouse=True)
    async def peripheral(self, mock_persist_driver):
        await persist.replace("peripherals", "p1", self.SAVED | {"params": self.PARAMS})
        await peripherals.init()
        yield peripherals.get("p1")
        for p in list(peripherals.get_all()):
            await p.cleanup_ports(persisted_data=True, trigger_event=False)
            await peripherals.remove(p.get_id())

    @pytest.fixture
    def call(self, mock_api_request_maker):
        async def call(method, func, *args, **kwargs):
            level = core_api.ACCESS_LEVEL_ADMIN
            return await func(mock_api_request_maker(method, "/api/peripherals", access_level=level, **kwargs), *args)

        return call

    async def test_get(self, call):
        (result,) = await call("GET", peripherals_api_funcs.get_peripherals)
        assert "does.not.Exist" in result.pop("error")
        assert result == self.SAVED | {
            "driver_display_name": "Exist",
            "enabled": False,
            "online": False,
            "profile_id": None,
            "params": {"host": "set", "password": "set"},
            "ports": [],
        }

    async def test_init_ports_starts_nothing(self, peripheral):
        await peripheral.init_ports()
        assert not peripheral.is_enabled()

    @pytest.mark.parametrize("query", [{"secrets": "true"}, {}])
    async def test_restore_backup(self, call, query):
        backup = await call("GET", peripherals_api_funcs.get_peripherals, query=query)
        await call("PUT", peripherals_api_funcs.put_peripherals, backup)

        assert await persist.query("peripherals") == [self.SAVED | {"params": self.PARAMS}]

    async def test_name_is_taken(self, call):
        with pytest.raises(core_api.APIError, match="duplicate-peripheral"):
            await call(
                "POST",
                peripherals_api_funcs.post_peripherals,
                {"driver": MOCK_PERIPHERAL1_DATA["driver"], "name": "p1", "params": {"dummy_param": "v"}},
            )

    async def test_change_driver(self, call):
        params = {"driver": MOCK_PERIPHERAL1_DATA["driver"], "params": {"dummy_param": "v"}}
        result = await call("PATCH", peripherals_api_funcs.patch_peripheral, "p1", params)

        assert result["error"] is None
        assert result["ports"] == ["p1.id1", "p1.id2"]

    async def test_delete(self, call):
        await call("DELETE", peripherals_api_funcs.delete_peripheral, "p1")

        assert not peripherals.get("p1")
        assert await persist.query("peripherals") == []


class TestProfileChange:
    DRIVER = MOCK_PERIPHERAL1_DATA["driver"]

    @pytest.fixture(autouse=True)
    async def peripheral(self, mock_persist_driver):
        manager = peripherals.manager
        await manager.add_profile({"id": "p", "driver": self.DRIVER, "params": {"dummy_param": "old"}})
        p = await peripherals.add({"driver": self.DRIVER, "name": "p1", "profile_id": "p", "params": {}})
        await p.init_ports()
        yield p
        for p in list(peripherals.get_all()):
            await p.cleanup_ports(persisted_data=True, trigger_event=False)
            await peripherals.remove(p.get_id())
        await manager.remove_profile("p")

    async def test_ports_come_back_as_they_were(self):
        await core_ports.get("p1.id1").set_attr("display_name", "Mine")
        await core_ports.get("p1.id1").save()
        await peripherals.manager.update_profile("p", {"params": {"dummy_param": "new"}})

        p = peripherals.get("p1")
        assert p._dummy_param == "new"
        assert [port.get_id() for port in p.get_ports()] == ["p1.id1", "p1.id2"]
        assert await core_ports.get("p1.id1").get_attr("display_name") == "Mine"

    async def test_failure_tells_consumers(self, mocker):
        mocker.patch.object(MockPeripheral, "handle_init", side_effect=ValueError("refused"))
        spy_trigger = mocker.patch("qtoggleserver.core.events.trigger")
        await peripherals.manager.update_profile("p", {"params": {"dummy_param": "new"}})

        event = spy_trigger.call_args.args[0]
        assert isinstance(event, PeripheralUpdate)
        assert event.get_peripheral().get_error() == "refused"
        assert core_ports.get("p1.id1") is None

    async def test_changes_wait_for_each_other(self, mock_api_request_maker, mocker):
        request = mock_api_request_maker("DELETE", "/", access_level=core_api.ACCESS_LEVEL_ADMIN)
        mocker.patch.object(peripherals.manager, "lock", asyncio.Lock())
        async with peripherals.manager.lock:
            task = asyncio.create_task(peripherals_api_funcs.delete_peripheral(request, "p1"))
            await asyncio.sleep(0.01)
            assert peripherals.get("p1")

        await task
        assert not peripherals.get("p1")
