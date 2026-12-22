import pytest

from qtoggleserver import peripherals, persist
from qtoggleserver.core import api as core_api
from qtoggleserver.core import events as core_events
from qtoggleserver.core.ports import BasePort
from qtoggleserver.peripherals.api import funcs as peripherals_api_funcs
from qtoggleserver.slaves import devices as slaves_devices
from qtoggleserver.slaves.devices import Slave
from tests.unit.qtoggleserver.mock.peripherals import MockPeripheral, make_mock_peripheral


MOCK_PERIPHERAL1_DATA = {
    "driver": "tests.unit.qtoggleserver.mock.peripherals.MockPeripheral",
    "params": {"dummy_param": "dummy_value1"},
    "name": "peripheral1",
    "display_name": "",
    "id": "peripheral1",
    "static": False,
    "enabled": False,
    "force_enabled": None,
    "online": False,
    "ports": [],
}

MOCK_PERIPHERAL2_DATA = {
    "driver": "tests.unit.qtoggleserver.mock.peripherals.MockPeripheral",
    "params": {"dummy_param": "dummy_value2"},
    "name": "peripheral2",
    "display_name": "",
    "id": "peripheral2",
    "static": False,
    "enabled": False,
    "force_enabled": None,
    "online": False,
    "ports": [],
}

MOCK_PERIPHERAL3_DATA = {
    "driver": "tests.unit.qtoggleserver.mock.peripherals.MockPeripheral",
    "params": {"dummy_param": "dummy_value3"},
    "name": "peripheral3",
    "display_name": "",
    "id": "peripheral3",
    "static": False,
    "enabled": False,
    "force_enabled": None,
    "online": False,
    "ports": [],
}


def _driver_args(payload: dict) -> dict:
    """The args a payload is added with: the output-only fields of `to_json()` never reach the driver."""
    return {k: v for k, v in payload.items() if k not in ("id", "enabled", "online", "ports")}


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
        payload.pop("static")
        payload.pop("id")
        request = mock_api_request_maker("POST", "/api/peripherals", access_level=core_api.ACCESS_LEVEL_ADMIN)

        spy_add = mocker.patch("qtoggleserver.peripherals.add", return_value=mock_peripheral2)
        spy_init_ports = mocker.patch.object(mock_peripheral2, "init_ports")
        result = await peripherals_api_funcs.post_peripherals(request, payload)

        spy_add.assert_called_once_with(_driver_args(payload))
        spy_init_ports.assert_called_once_with()

        assert result == MOCK_PERIPHERAL2_DATA

    async def test_ok_no_name(self, mock_api_request_maker, mock_peripheral1, mocker):
        mock_peripheral2 = make_mock_peripheral(params=MOCK_PERIPHERAL2_DATA["params"])

        payload = MOCK_PERIPHERAL2_DATA.copy()
        payload.pop("static")
        payload.pop("name")
        payload.pop("id")
        request = mock_api_request_maker("POST", "/api/peripherals", access_level=core_api.ACCESS_LEVEL_ADMIN)

        spy_add = mocker.patch("qtoggleserver.peripherals.add", return_value=mock_peripheral2)
        spy_init_ports = mocker.patch.object(mock_peripheral2, "init_ports")
        result = await peripherals_api_funcs.post_peripherals(request, payload)

        spy_add.assert_called_once_with(_driver_args(payload))
        spy_init_ports.assert_called_once_with()

        assert result.pop("id")
        assert result == dict(payload, name=None, static=False, enabled=False, force_enabled=None, online=False)

    async def test_no_such_driver(self, mock_api_request_maker, mock_peripheral1):
        payload = MOCK_PERIPHERAL2_DATA.copy()
        payload.pop("static")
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
        assert e.value.params == {"field": "params"}

    async def test_duplicate_peripheral(self, mock_api_request_maker, mock_peripheral1):
        payload = MOCK_PERIPHERAL1_DATA.copy()
        payload.pop("static")
        request = mock_api_request_maker("POST", "/api/peripherals", access_level=core_api.ACCESS_LEVEL_ADMIN)

        with pytest.raises(core_api.APIError, match="duplicate-peripheral") as e:
            await peripherals_api_funcs.post_peripherals(request, payload)
        assert e.value.status == 400

    async def test_invalid_name(self, mock_api_request_maker, mock_peripheral1):
        payload = MOCK_PERIPHERAL2_DATA.copy()
        payload.pop("static")
        payload["name"] = "bad name"
        request = mock_api_request_maker("POST", "/api/peripherals", access_level=core_api.ACCESS_LEVEL_ADMIN)

        with pytest.raises(core_api.APIError, match="invalid-field") as e:
            await peripherals_api_funcs.post_peripherals(request, payload)
        assert e.value.status == 400
        assert e.value.params == {"field": "name"}

    async def test_display_name_must_be_string(self, mock_api_request_maker, mock_peripheral1):
        payload = MOCK_PERIPHERAL2_DATA.copy()
        payload.pop("static")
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
        payload.pop("static")
        request = mock_api_request_maker("POST", "/api/peripherals", access_level=core_api.ACCESS_LEVEL_ADMIN)

        mocker.patch("qtoggleserver.peripherals.add", return_value=mock_peripheral2)
        mocker.patch.object(mock_peripheral2, "init_ports", side_effect=Exception("init failed"))
        spy_remove = mocker.patch("qtoggleserver.peripherals.remove")
        spy_trigger_add = mocker.patch.object(mock_peripheral2, "trigger_add")
        spy_trigger_remove = mocker.patch.object(mock_peripheral2, "trigger_remove")

        with pytest.raises(core_api.APIError, match="invalid-request") as e:
            await peripherals_api_funcs.post_peripherals(request, payload)

        assert e.value.status == 400
        spy_trigger_add.assert_called_once_with()
        spy_remove.assert_called_once_with(mock_peripheral2.get_id())
        spy_trigger_remove.assert_called_once_with()

    async def test_update_after_ports_init(self, mock_api_request_maker, mock_peripheral1, mocker):
        mock_peripheral2 = make_mock_peripheral(
            name=MOCK_PERIPHERAL2_DATA["name"],
            params=MOCK_PERIPHERAL2_DATA["params"],
        )
        payload = {"driver": MOCK_PERIPHERAL2_DATA["driver"], "name": "peripheral2", "params": {"dummy_param": "v"}}
        request = mock_api_request_maker("POST", "/api/peripherals", access_level=core_api.ACCESS_LEVEL_ADMIN)

        manager = mocker.MagicMock()
        mocker.patch("qtoggleserver.peripherals.add", return_value=mock_peripheral2)
        manager.attach_mock(mocker.patch.object(mock_peripheral2, "trigger_add"), "trigger_add")
        manager.attach_mock(mocker.patch.object(mock_peripheral2, "init_ports"), "init_ports")
        manager.attach_mock(mocker.patch.object(mock_peripheral2, "trigger_update"), "trigger_update")

        await peripherals_api_funcs.post_peripherals(request, payload)

        assert manager.mock_calls == [mocker.call.trigger_add(), mocker.call.init_ports(), mocker.call.trigger_update()]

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
        payload.pop("static")
        request = mock_api_request_maker("POST", "/api/peripherals", access_level=core_api.ACCESS_LEVEL_ADMIN)

        spy_add = mocker.patch("qtoggleserver.peripherals.add", return_value=mock_peripheral2)
        spy_init_ports = mocker.patch.object(mock_peripheral2, "init_ports")
        result = await peripherals_api_funcs.post_peripherals(request, payload)

        spy_add.assert_called_once_with(_driver_args(payload))
        spy_init_ports.assert_called_once_with()
        assert result["display_name"] == "Peripheral Two"

    async def test_normal_user_permissions(self, mock_api_request_maker, mock_peripheral1):
        payload = MOCK_PERIPHERAL2_DATA.copy()
        payload.pop("static")
        request = mock_api_request_maker("POST", "/api/peripherals", access_level=core_api.ACCESS_LEVEL_NORMAL)

        with pytest.raises(core_api.APIError, match="forbidden") as e:
            await peripherals_api_funcs.post_peripherals(request, payload)
        assert e.value.status == 403

    async def test_viewonly_user_permissions(self, mock_api_request_maker, mock_peripheral1):
        payload = MOCK_PERIPHERAL2_DATA.copy()
        payload.pop("static")
        request = mock_api_request_maker("POST", "/api/peripherals", access_level=core_api.ACCESS_LEVEL_VIEWONLY)

        with pytest.raises(core_api.APIError, match="forbidden") as e:
            await peripherals_api_funcs.post_peripherals(request, payload)
        assert e.value.status == 403

    async def test_anonymous_user_permissions(self, mock_api_request_maker, mock_peripheral1):
        payload = MOCK_PERIPHERAL2_DATA.copy()
        payload.pop("static")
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


async def migrate(p: MockPeripheral, new_driver: str, new_name: str | None, new_params: dict) -> None:
    will_id_change, _new_id = await peripherals.prepare_migration(p, new_driver, new_name, new_params)
    if will_id_change:
        await peripherals.cleanup_migration(p, new_name)


class TestPatchPeripheral:
    async def test_ok(self, mock_api_request_maker, mock_peripheral1, mocker):
        mock_peripheral2 = make_mock_peripheral(
            name=MOCK_PERIPHERAL2_DATA["name"],
            params=MOCK_PERIPHERAL2_DATA["params"],
        )
        payload = MOCK_PERIPHERAL2_DATA.copy()
        payload.pop("static")

        request = mock_api_request_maker(
            "PATCH", f"/api/peripherals/{mock_peripheral1.get_id()}", access_level=core_api.ACCESS_LEVEL_ADMIN
        )
        spy_cleanup_ports = mocker.patch.object(mock_peripheral1, "cleanup_ports")
        spy_remove = mocker.patch("qtoggleserver.peripherals.remove")
        spy_add = mocker.patch("qtoggleserver.peripherals.add", return_value=mock_peripheral2)
        spy_init_ports = mocker.patch.object(mock_peripheral2, "init_ports")
        spy_trigger_update = mocker.patch.object(mock_peripheral2, "trigger_update")

        result = await peripherals_api_funcs.patch_peripheral(request, mock_peripheral1.get_id(), payload)

        spy_cleanup_ports.assert_called_once_with(persisted_data=False, trigger_event=False)
        spy_remove.assert_called_once_with(mock_peripheral1.get_id(), persisted_data=False)
        spy_add.assert_called_once_with(_driver_args(payload))
        spy_init_ports.assert_called_once_with()
        spy_trigger_update.assert_called_once_with()
        assert result == MOCK_PERIPHERAL2_DATA

    async def test_preserves_persisted_data(self, mock_api_request_maker, mock_peripheral1, mocker):
        # cleanup_ports and remove must both be called with persisted_data=False when params change
        payload = MOCK_PERIPHERAL1_DATA.copy()
        payload.pop("static")
        # Change params to trigger structural change path
        payload["params"] = {"dummy_param": "new_value"}

        request = mock_api_request_maker(
            "PATCH", f"/api/peripherals/{mock_peripheral1.get_id()}", access_level=core_api.ACCESS_LEVEL_ADMIN
        )
        spy_cleanup_ports = mocker.patch.object(mock_peripheral1, "cleanup_ports")
        spy_remove = mocker.patch("qtoggleserver.peripherals.remove")
        mocker.patch("qtoggleserver.peripherals.add", return_value=mock_peripheral1)
        mocker.patch.object(mock_peripheral1, "init_ports")

        await peripherals_api_funcs.patch_peripheral(request, mock_peripheral1.get_id(), payload)

        spy_cleanup_ports.assert_called_once_with(persisted_data=False, trigger_event=False)
        spy_remove.assert_called_once_with(mock_peripheral1.get_id(), persisted_data=False)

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
        spy_remove = mocker.patch("qtoggleserver.peripherals.remove")
        mocker.patch("qtoggleserver.peripherals.add", return_value=mock_peripheral1)
        mocker.patch.object(mock_peripheral1, "init_ports")

        await peripherals_api_funcs.patch_peripheral(request, mock_peripheral1.get_id(), payload)

        # cleanup_ports and remove MUST be called because force_enabled is structural
        spy_cleanup_ports.assert_called_once_with(persisted_data=False, trigger_event=False)
        spy_remove.assert_called_once_with(mock_peripheral1.get_id(), persisted_data=False)

    async def test_driver_change_triggers_removal(self, mock_api_request_maker, mock_peripheral1, mocker):
        # Changing driver should trigger removal/re-add (structural change)
        payload = {
            "driver": "different.driver.class",
        }

        request = mock_api_request_maker(
            "PATCH", f"/api/peripherals/{mock_peripheral1.get_id()}", access_level=core_api.ACCESS_LEVEL_ADMIN
        )
        spy_cleanup_ports = mocker.patch.object(mock_peripheral1, "cleanup_ports")
        spy_remove = mocker.patch("qtoggleserver.peripherals.remove")
        mocker.patch("qtoggleserver.peripherals.add", return_value=mock_peripheral1)
        mocker.patch.object(mock_peripheral1, "init_ports")

        await peripherals_api_funcs.patch_peripheral(request, mock_peripheral1.get_id(), payload)

        # cleanup_ports and remove MUST be called because driver is structural
        spy_cleanup_ports.assert_called_once_with(persisted_data=False, trigger_event=False)
        spy_remove.assert_called_once_with(mock_peripheral1.get_id(), persisted_data=False)

    async def test_no_such_peripheral(self, mock_api_request_maker, mock_peripheral1):
        payload = MOCK_PERIPHERAL2_DATA.copy()
        payload.pop("static")
        request = mock_api_request_maker(
            "PATCH", "/api/peripherals/nonexistent", access_level=core_api.ACCESS_LEVEL_ADMIN
        )
        with pytest.raises(core_api.APIError, match="no-such-peripheral") as e:
            await peripherals_api_funcs.patch_peripheral(request, "nonexistent", payload)
        assert e.value.status == 404

    async def test_static_peripheral_not_removable(self, mock_api_request_maker, mock_peripheral1, mocker):
        mocker.patch.object(mock_peripheral1, "is_static", return_value=True)
        payload = MOCK_PERIPHERAL1_DATA.copy()
        payload.pop("static")
        request = mock_api_request_maker(
            "PATCH", f"/api/peripherals/{mock_peripheral1.get_id()}", access_level=core_api.ACCESS_LEVEL_ADMIN
        )
        with pytest.raises(core_api.APIError, match="peripheral-not-removable") as e:
            await peripherals_api_funcs.patch_peripheral(request, mock_peripheral1.get_id(), payload)
        assert e.value.status == 400

    async def test_no_such_driver(self, mock_api_request_maker, mock_peripheral1, mocker):
        payload = MOCK_PERIPHERAL2_DATA.copy()
        payload.pop("static")
        payload["driver"] = "does.not.exist"
        request = mock_api_request_maker(
            "PATCH", f"/api/peripherals/{mock_peripheral1.get_id()}", access_level=core_api.ACCESS_LEVEL_ADMIN
        )
        mocker.patch.object(mock_peripheral1, "cleanup_ports")
        mocker.patch("qtoggleserver.peripherals.remove")
        mocker.patch("qtoggleserver.peripherals.add", side_effect=peripherals.DriverLoadError("does.not.exist"))
        with pytest.raises(core_api.APIError, match="no-such-driver") as e:
            await peripherals_api_funcs.patch_peripheral(request, mock_peripheral1.get_id(), payload)
        assert e.value.status == 404

    async def test_add_failure_restores_old_peripheral(self, mock_api_request_maker, mock_peripheral1, mocker):
        # When peripherals.add() fails, the old peripheral should be re-added
        payload = MOCK_PERIPHERAL2_DATA.copy()
        payload.pop("static")
        mocker.patch.object(mock_peripheral1, "cleanup_ports")
        mocker.patch("qtoggleserver.peripherals.remove")

        restored_peripheral = make_mock_peripheral(
            name=MOCK_PERIPHERAL1_DATA["name"],
            params=MOCK_PERIPHERAL1_DATA["params"],
        )
        # First call raises, second call (restore) succeeds
        mock_add = mocker.patch(
            "qtoggleserver.peripherals.add",
            side_effect=[peripherals.DriverLoadError("bad.driver"), restored_peripheral],
        )
        spy_init_ports = mocker.patch.object(restored_peripheral, "init_ports")

        request = mock_api_request_maker(
            "PATCH", f"/api/peripherals/{mock_peripheral1.get_id()}", access_level=core_api.ACCESS_LEVEL_ADMIN
        )
        with pytest.raises(core_api.APIError, match="no-such-driver"):
            await peripherals_api_funcs.patch_peripheral(request, mock_peripheral1.get_id(), payload)

        # add() called twice: once with new args, once to restore old args
        assert mock_add.call_count == 2
        restore_call_args = mock_add.call_args_list[1][0][0]
        assert restore_call_args["driver"] == mock_peripheral1.get_driver()
        assert restore_call_args["name"] == mock_peripheral1.get_name()
        assert restore_call_args["params"] == mock_peripheral1.get_params()
        spy_init_ports.assert_called_once()

    async def test_reserved_param_keeps_old_peripheral(self, mock_api_request_maker, mock_peripheral1):
        payload = {"driver": MOCK_PERIPHERAL1_DATA["driver"], "params": {"dummy_param": "new", "name": "x"}}
        request = mock_api_request_maker(
            "PATCH", "/api/peripherals/peripheral1", access_level=core_api.ACCESS_LEVEL_ADMIN
        )

        with pytest.raises(core_api.APIError, match="invalid-field") as e:
            await peripherals_api_funcs.patch_peripheral(request, "peripheral1", payload)
        assert e.value.params == {"field": "params"}
        assert peripherals.get("peripheral1").get_params() == MOCK_PERIPHERAL1_DATA["params"]

    async def test_init_ports_failure_disables_new_peripheral(self, mock_api_request_maker, mock_peripheral1, mocker):
        mock_peripheral2 = make_mock_peripheral(
            name=MOCK_PERIPHERAL2_DATA["name"],
            params=MOCK_PERIPHERAL2_DATA["params"],
        )
        payload = MOCK_PERIPHERAL2_DATA.copy()
        payload.pop("static")

        request = mock_api_request_maker(
            "PATCH", f"/api/peripherals/{mock_peripheral1.get_id()}", access_level=core_api.ACCESS_LEVEL_ADMIN
        )
        mocker.patch.object(mock_peripheral1, "cleanup_ports")
        spy_remove = mocker.patch("qtoggleserver.peripherals.remove")
        mocker.patch("qtoggleserver.peripherals.add", return_value=mock_peripheral2)
        mocker.patch.object(mock_peripheral2, "init_ports", side_effect=Exception("init failed"))
        spy_set_force_enabled = mocker.patch.object(mock_peripheral2, "set_force_enabled")
        spy_disable = mocker.patch.object(mock_peripheral2, "disable")

        with pytest.raises(core_api.APIError, match="invalid-request") as e:
            await peripherals_api_funcs.patch_peripheral(request, mock_peripheral1.get_id(), payload)
        assert e.value.status == 400
        spy_remove.assert_called_once_with(mock_peripheral1.get_id(), persisted_data=False)
        spy_set_force_enabled.assert_called_once_with(False)
        spy_disable.assert_called_once_with()

    async def test_normal_user_permissions(self, mock_api_request_maker, mock_peripheral1):
        payload = MOCK_PERIPHERAL2_DATA.copy()
        payload.pop("static")
        request = mock_api_request_maker(
            "PATCH", f"/api/peripherals/{mock_peripheral1.get_id()}", access_level=core_api.ACCESS_LEVEL_NORMAL
        )
        with pytest.raises(core_api.APIError, match="forbidden") as e:
            await peripherals_api_funcs.patch_peripheral(request, mock_peripheral1.get_id(), payload)
        assert e.value.status == 403

    async def test_viewonly_user_permissions(self, mock_api_request_maker, mock_peripheral1):
        payload = MOCK_PERIPHERAL2_DATA.copy()
        payload.pop("static")
        request = mock_api_request_maker(
            "PATCH", f"/api/peripherals/{mock_peripheral1.get_id()}", access_level=core_api.ACCESS_LEVEL_VIEWONLY
        )
        with pytest.raises(core_api.APIError, match="forbidden") as e:
            await peripherals_api_funcs.patch_peripheral(request, mock_peripheral1.get_id(), payload)
        assert e.value.status == 403

    async def test_anonymous_user_permissions(self, mock_api_request_maker, mock_peripheral1):
        payload = MOCK_PERIPHERAL2_DATA.copy()
        payload.pop("static")
        request = mock_api_request_maker(
            "PATCH", f"/api/peripherals/{mock_peripheral1.get_id()}", access_level=core_api.ACCESS_LEVEL_NONE
        )
        with pytest.raises(core_api.APIError, match="authentication-required") as e:
            await peripherals_api_funcs.patch_peripheral(request, mock_peripheral1.get_id(), payload)
        assert e.value.status == 401

    async def test_rename_migrates_port_data(self, mock_peripheral1, mock_persist_driver, mocker):
        from qtoggleserver import peripherals

        await persist.replace(BasePort.PERSIST_COLLECTION, "peripheral1.id1", {"id": "peripheral1.id1", "tag": "t1"})
        await persist.replace(BasePort.PERSIST_COLLECTION, "peripheral1.id2", {"id": "peripheral1.id2", "tag": "t2"})

        mock_port1 = mocker.MagicMock()
        mock_port1.get_id.return_value = "peripheral1.id1"
        mock_port1.get_initial_id.return_value = "id1"
        mock_port2 = mocker.MagicMock()
        mock_port2.get_id.return_value = "peripheral1.id2"
        mock_port2.get_initial_id.return_value = "id2"
        mocker.patch.object(mock_peripheral1, "get_ports", return_value=[mock_port1, mock_port2])

        # Two-phase migration
        will_id_change, _new_id = await peripherals.prepare_migration(
            mock_peripheral1,
            mock_peripheral1.get_driver(),
            "peripheral2",
            mock_peripheral1.get_params(),
        )
        assert will_id_change is True
        if will_id_change:
            await peripherals.cleanup_migration(mock_peripheral1, "peripheral2")

        assert await persist.get(BasePort.PERSIST_COLLECTION, "peripheral2.id1") == {
            "id": "peripheral2.id1",
            "tag": "t1",
        }
        assert await persist.get(BasePort.PERSIST_COLLECTION, "peripheral2.id2") == {
            "id": "peripheral2.id2",
            "tag": "t2",
        }
        assert await persist.get(BasePort.PERSIST_COLLECTION, "peripheral1.id1") is None
        assert await persist.get(BasePort.PERSIST_COLLECTION, "peripheral1.id2") is None

    async def test_rename_removes_old_peripheral_entry(self, mock_peripheral1, mock_persist_driver, mocker):

        mocker.patch.object(mock_peripheral1, "get_ports", return_value=[])
        await persist.replace("peripherals", mock_peripheral1.get_id(), {"id": mock_peripheral1.get_id()})
        assert await persist.get("peripherals", mock_peripheral1.get_id()) is not None

        await migrate(
            mock_peripheral1,
            mock_peripheral1.get_driver(),
            "peripheral2",
            mock_peripheral1.get_params(),
        )

        assert await persist.get("peripherals", mock_peripheral1.get_id()) is None

    async def test_rename_same_name_noop(self, mock_peripheral1, mock_persist_driver, mocker):

        await persist.replace(BasePort.PERSIST_COLLECTION, "peripheral1.id1", {"id": "peripheral1.id1", "tag": "t1"})
        mock_port = mocker.MagicMock()
        mock_port.get_id.return_value = "peripheral1.id1"
        mock_port.get_initial_id.return_value = "id1"
        mocker.patch.object(mock_peripheral1, "get_ports", return_value=[mock_port])

        await migrate(
            mock_peripheral1,
            mock_peripheral1.get_driver(),
            "peripheral1",
            mock_peripheral1.get_params(),
        )

        # Port data should be untouched when old and new IDs are the same
        assert await persist.get(BasePort.PERSIST_COLLECTION, "peripheral1.id1") == {
            "id": "peripheral1.id1",
            "tag": "t1",
        }

    async def test_unnamed_peripheral_params_change_migrates_data(self, mock_persist_driver, mocker):
        """Test that changing params on an unnamed peripheral migrates persisted data."""
        from qtoggleserver import peripherals

        # Create an unnamed peripheral (will have auto-generated ID based on params hash)
        unnamed_peripheral = await peripherals.add(
            {"driver": MOCK_PERIPHERAL1_DATA["driver"], "params": {"dummy_param": "value1"}}
        )
        old_id = unnamed_peripheral.get_id()
        assert old_id.startswith("peripheral_")  # Auto-generated ID

        # Store some persisted data for the peripheral and its ports
        await persist.replace("peripherals", old_id, {"id": old_id, "data": "test"})
        await persist.replace(BasePort.PERSIST_COLLECTION, f"{old_id}.id1", {"id": f"{old_id}.id1", "tag": "t1"})

        mock_port = mocker.MagicMock()
        mock_port.get_id.return_value = f"{old_id}.id1"
        mock_port.get_initial_id.return_value = "id1"
        mocker.patch.object(unnamed_peripheral, "get_ports", return_value=[mock_port])

        # Migrate when params change
        await migrate(unnamed_peripheral, unnamed_peripheral.get_driver(), None, {"dummy_param": "value2"})

        # Old peripheral entry should be removed
        assert await persist.get("peripherals", old_id) is None

        # Port data should be migrated (unnamed peripheral ports don't have peripheral prefix)
        assert await persist.get(BasePort.PERSIST_COLLECTION, f"{old_id}.id1") is None
        assert await persist.get(BasePort.PERSIST_COLLECTION, "id1") == {"id": "id1", "tag": "t1"}

        await peripherals.remove(old_id, persisted_data=False)

    async def test_unnamed_peripheral_driver_change_migrates_data(self, mock_persist_driver, mocker):
        """Test that changing driver on an unnamed peripheral migrates persisted data."""
        from qtoggleserver import peripherals

        # Create an unnamed peripheral
        unnamed_peripheral = await peripherals.add(
            {"driver": MOCK_PERIPHERAL1_DATA["driver"], "params": {"dummy_param": "value1"}}
        )
        old_id = unnamed_peripheral.get_id()

        # Store persisted data
        await persist.replace("peripherals", old_id, {"id": old_id, "data": "test"})

        mocker.patch.object(unnamed_peripheral, "get_ports", return_value=[])

        # Migrate when driver changes (different driver class = different hash)
        new_driver = "some.other.Driver"
        await migrate(unnamed_peripheral, new_driver, None, {"dummy_param": "value1"})

        # Old peripheral entry should be removed
        assert await persist.get("peripherals", old_id) is None

        await peripherals.remove(old_id, persisted_data=False)

    async def test_unnamed_to_named_migrates_data(self, mock_persist_driver, mocker):
        """Test that adding a name to an unnamed peripheral migrates persisted data."""
        from qtoggleserver import peripherals

        # Create an unnamed peripheral
        unnamed_peripheral = await peripherals.add(
            {"driver": MOCK_PERIPHERAL1_DATA["driver"], "params": {"dummy_param": "value1"}}
        )
        old_id = unnamed_peripheral.get_id()
        assert old_id.startswith("peripheral_")

        # Store persisted data
        await persist.replace("peripherals", old_id, {"id": old_id, "data": "test"})
        await persist.replace(BasePort.PERSIST_COLLECTION, "id1", {"id": "id1", "tag": "t1"})

        mock_port = mocker.MagicMock()
        mock_port.get_id.return_value = "id1"
        mock_port.get_initial_id.return_value = "id1"
        mocker.patch.object(unnamed_peripheral, "get_ports", return_value=[mock_port])

        # Migrate when name is added (unnamed → named)
        await migrate(unnamed_peripheral, unnamed_peripheral.get_driver(), "my_device", {"dummy_param": "value1"})

        # Old peripheral entry should be removed
        assert await persist.get("peripherals", old_id) is None

        # Port data should be migrated to include peripheral name prefix
        assert await persist.get(BasePort.PERSIST_COLLECTION, "id1") is None
        assert await persist.get(BasePort.PERSIST_COLLECTION, "my_device.id1") == {"id": "my_device.id1", "tag": "t1"}

        await peripherals.remove(old_id, persisted_data=False)

    async def test_named_to_unnamed_migrates_data(self, mock_peripheral1, mock_persist_driver, mocker):
        """Test that removing a name from a named peripheral migrates persisted data."""

        # mock_peripheral1 has name="peripheral1"
        old_id = mock_peripheral1.get_id()
        assert old_id == "peripheral1"

        # Store persisted data
        await persist.replace("peripherals", old_id, {"id": old_id, "data": "test"})
        await persist.replace(BasePort.PERSIST_COLLECTION, "peripheral1.id1", {"id": "peripheral1.id1", "tag": "t1"})

        mock_port = mocker.MagicMock()
        mock_port.get_id.return_value = "peripheral1.id1"
        mock_port.get_initial_id.return_value = "id1"
        mocker.patch.object(mock_peripheral1, "get_ports", return_value=[mock_port])

        # Migrate when name is removed (named → unnamed)
        await migrate(mock_peripheral1, mock_peripheral1.get_driver(), None, mock_peripheral1.get_params())

        # Old peripheral entry should be removed
        assert await persist.get("peripherals", old_id) is None

        # Port data should be migrated to remove peripheral name prefix
        assert await persist.get(BasePort.PERSIST_COLLECTION, "peripheral1.id1") is None
        assert await persist.get(BasePort.PERSIST_COLLECTION, "id1") == {"id": "id1", "tag": "t1"}

    async def test_rename_not_called_when_name_unchanged(self, mock_api_request_maker, mock_peripheral1, mocker):
        spy_prepare = mocker.patch("qtoggleserver.peripherals.prepare_migration", return_value=(False, None))
        spy_cleanup = mocker.patch("qtoggleserver.peripherals.cleanup_migration")
        payload = MOCK_PERIPHERAL1_DATA.copy()
        payload.pop("static")
        request = mock_api_request_maker(
            "PATCH", f"/api/peripherals/{mock_peripheral1.get_id()}", access_level=core_api.ACCESS_LEVEL_ADMIN
        )
        mocker.patch.object(mock_peripheral1, "cleanup_ports")
        mocker.patch("qtoggleserver.peripherals.remove")
        mocker.patch("qtoggleserver.peripherals.add", return_value=mock_peripheral1)
        mocker.patch.object(mock_peripheral1, "init_ports")

        await peripherals_api_funcs.patch_peripheral(request, mock_peripheral1.get_id(), payload)

        # No structural change, so migration should not be called at all
        spy_prepare.assert_not_called()
        spy_cleanup.assert_not_called()

    async def test_rename_called_when_name_changes(self, mock_api_request_maker, mock_peripheral1, mocker):
        spy_prepare = mocker.patch("qtoggleserver.peripherals.prepare_migration", return_value=(True, "peripheral2"))
        spy_cleanup = mocker.patch("qtoggleserver.peripherals.cleanup_migration")
        mock_peripheral2 = make_mock_peripheral(
            name=MOCK_PERIPHERAL2_DATA["name"],
            params=MOCK_PERIPHERAL2_DATA["params"],
        )
        payload = MOCK_PERIPHERAL2_DATA.copy()
        payload.pop("static")
        request = mock_api_request_maker(
            "PATCH", f"/api/peripherals/{mock_peripheral1.get_id()}", access_level=core_api.ACCESS_LEVEL_ADMIN
        )
        mocker.patch.object(mock_peripheral1, "cleanup_ports")
        mocker.patch("qtoggleserver.peripherals.remove")
        mocker.patch("qtoggleserver.peripherals.add", return_value=mock_peripheral2)
        mocker.patch.object(mock_peripheral2, "init_ports")

        await peripherals_api_funcs.patch_peripheral(request, mock_peripheral1.get_id(), payload)

        spy_prepare.assert_called_once_with(mock_peripheral1, payload["driver"], payload["name"], payload["params"])
        spy_cleanup.assert_called_once_with(mock_peripheral1, payload["name"])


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
        payload2.pop("static")
        payload3.pop("static")

        request = mock_api_request_maker("PUT", "/api/peripherals", access_level=core_api.ACCESS_LEVEL_ADMIN)
        spy_cleanup_ports = mocker.patch.object(mock_peripheral1, "cleanup_ports")
        spy_remove = mocker.patch("qtoggleserver.peripherals.remove")
        spy_add = mocker.patch("qtoggleserver.peripherals.add", side_effect=[mock_peripheral2, mock_peripheral3])
        spy_init_ports2 = mocker.patch.object(mock_peripheral2, "init_ports")
        spy_init_ports3 = mocker.patch.object(mock_peripheral3, "init_ports")
        spy_trigger_remove = mocker.patch.object(mock_peripheral1, "trigger_remove")
        spy_trigger_add2 = mocker.patch.object(mock_peripheral2, "trigger_add")
        spy_trigger_add3 = mocker.patch.object(mock_peripheral3, "trigger_add")

        result = await peripherals_api_funcs.put_peripherals(request, [payload2, payload3])

        spy_cleanup_ports.assert_called_once_with(persisted_data=True)
        spy_remove.assert_called_once_with(mock_peripheral1.get_id(), persisted_data=True)
        spy_add.assert_has_calls([mocker.call(_driver_args(payload2)), mocker.call(_driver_args(payload3))])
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
        spy_add = mocker.patch("qtoggleserver.peripherals.add", return_value=mock_peripheral2)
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
        payload2.pop("static")
        payload3.pop("static")

        request = mock_api_request_maker("PUT", "/api/peripherals", access_level=core_api.ACCESS_LEVEL_ADMIN)
        mocker.patch.object(mock_peripheral1, "cleanup_ports")
        mocker.patch("qtoggleserver.peripherals.remove")
        mocker.patch("qtoggleserver.peripherals.add", side_effect=[failing_peripheral, healthy_peripheral])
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

        return slave

    async def test_post_refused(self, slave_peripheral2, mock_api_request_maker, mock_peripheral1):
        payload = MOCK_PERIPHERAL2_DATA.copy()
        payload.pop("static")
        request = mock_api_request_maker("POST", "/api/peripherals", access_level=core_api.ACCESS_LEVEL_ADMIN)

        with pytest.raises(core_api.APIError, match="duplicate-peripheral") as e:
            await peripherals_api_funcs.post_peripherals(request, payload)
        assert e.value.status == 400

    async def test_post_dotted_name_refused(self, slave_peripheral2, mock_api_request_maker, mock_peripheral1):
        """Test that a dotted name is refused when its first part is a slave's name."""
        payload = MOCK_PERIPHERAL2_DATA.copy()
        payload.pop("static")
        payload["name"] = f"{MOCK_PERIPHERAL2_DATA['name']}.extra"
        request = mock_api_request_maker("POST", "/api/peripherals", access_level=core_api.ACCESS_LEVEL_ADMIN)

        with pytest.raises(core_api.APIError, match="duplicate-peripheral"):
            await peripherals_api_funcs.post_peripherals(request, payload)

    async def test_rename_refused(self, slave_peripheral2, mock_api_request_maker, mock_peripheral1):
        payload = MOCK_PERIPHERAL2_DATA.copy()
        payload.pop("static")
        request = mock_api_request_maker(
            "PATCH", f"/api/peripherals/{mock_peripheral1.get_id()}", access_level=core_api.ACCESS_LEVEL_ADMIN
        )

        with pytest.raises(core_api.APIError, match="duplicate-peripheral") as e:
            await peripherals_api_funcs.patch_peripheral(request, mock_peripheral1.get_id(), payload)
        assert e.value.status == 400

        # The refusal must come before the peripheral is torn down for the re-add
        assert peripherals.get(mock_peripheral1.get_id()) is mock_peripheral1

    async def test_unrelated_name_allowed(self, slave_peripheral2, mock_api_request_maker, mock_peripheral1, mocker):
        payload = MOCK_PERIPHERAL3_DATA.copy()
        payload.pop("static")
        request = mock_api_request_maker("POST", "/api/peripherals", access_level=core_api.ACCESS_LEVEL_ADMIN)
        mocker.patch.object(MockPeripheral, "init_ports")

        result = await peripherals_api_funcs.post_peripherals(request, payload)

        assert result["name"] == MOCK_PERIPHERAL3_DATA["name"]
        await peripherals.remove(result["id"], persisted_data=True)

    async def test_restore_skips_clashing_peripheral(self, slave_peripheral2, mock_api_request_maker, mocker):
        """Test that a backup written before the rule does not put a peripheral back into a slave's namespace."""
        payload2 = MOCK_PERIPHERAL2_DATA.copy()
        payload2.pop("static")
        payload3 = MOCK_PERIPHERAL3_DATA.copy()
        payload3.pop("static")
        request = mock_api_request_maker("PUT", "/api/peripherals", access_level=core_api.ACCESS_LEVEL_ADMIN)
        mocker.patch.object(MockPeripheral, "init_ports")

        await peripherals_api_funcs.put_peripherals(request, [payload2, payload3])

        # The clashing one is skipped, the rest of the restore goes on
        assert peripherals.get(MOCK_PERIPHERAL2_DATA["id"]) is None
        assert peripherals.get(MOCK_PERIPHERAL3_DATA["id"]) is not None
        await peripherals.remove(MOCK_PERIPHERAL3_DATA["id"], persisted_data=True)


class TestPatchPeripheralPortRemoveEvents:
    """The old ports' port-remove events must say whether the ports come back, whatever the outcome."""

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

        assert port_events == [
            ("remove", "p1.id1", True),
            ("remove", "p1.id2", True),
            ("add", "p2.id1"),
            ("add", "p2.id2"),
        ]

    async def test_rename_rolled_back(self, peripheral, port_events, mock_api_request_maker):
        with pytest.raises(core_api.APIError, match="no-such-driver"):
            await self.patch(mock_api_request_maker, {"name": "p2", "driver": "does.not.exist"})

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

        assert port_events == [("remove", "p1.id1", True), ("remove", "p1.id2", True)]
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
        assert await persist.get(BasePort.PERSIST_COLLECTION, "p2.id1") == {"id": "p2.id1", "tag": "t1"}

    async def test_unnamed_params_change(self, mock_api_request_maker, mocker):
        # An unnamed peripheral's id comes from its params, so changing them changes the id
        p = await peripherals.add({"driver": MOCK_PERIPHERAL1_DATA["driver"], "dummy_param": "v1"})
        await p.init_ports()
        old_id = p.get_id()

        await self.patch(mock_api_request_maker, mocker, p, {"params": {"dummy_param": "v2"}})

        persisted = await persist.query("peripherals")
        assert len(persisted) == 1
        assert persisted[0]["id"] != old_id
        assert persisted[0]["params"] == {"dummy_param": "v2"}
        assert persisted[0]["force_enabled"] is False

    async def test_same_id(self, mock_api_request_maker, mocker):
        p = await peripherals.add({"driver": MOCK_PERIPHERAL1_DATA["driver"], "dummy_param": "v1", "name": "p1"})
        await p.init_ports()

        await self.patch(mock_api_request_maker, mocker, p, {"params": {"dummy_param": "v2"}})

        persisted = await persist.query("peripherals")
        assert [(d["id"], d["params"], d["force_enabled"]) for d in persisted] == [("p1", {"dummy_param": "v2"}, False)]
