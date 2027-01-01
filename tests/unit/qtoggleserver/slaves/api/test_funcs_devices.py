import types

from datetime import UTC, datetime

import pytest

from qtoggleserver.core import api as core_api
from qtoggleserver.core import port_prefixes
from qtoggleserver.core.device import attrs as core_device_attrs
from qtoggleserver.slaves import devices as slaves_devices
from qtoggleserver.slaves.api.funcs import devices as devices_api_funcs
from qtoggleserver.slaves.devices import Slave
from qtoggleserver.slaves.discover.apclients import DiscoveredDevice


# An older slave shows its Wi-Fi key, but not its passwords
ATTRS = {"name": "old", "wifi_ssid": "home", "wifi_key": "the-secret", "admin_password": "set", "definitions": {}}


@pytest.fixture
async def slave(mocker) -> Slave:
    slave = Slave(name="old", scheme="http", host="h", port=80, path="", admin_password="")
    slave._cached_attrs = dict(ATTRS)
    mocker.patch.dict(slaves_devices._slaves_by_name, {"old": slave}, clear=True)
    mocker.patch.object(slave, "is_enabled", return_value=True)
    mocker.patch.object(slave, "is_online", return_value=True)
    mocker.patch.object(slave, "is_ready", return_value=True)
    slave._online = True
    mocker.patch.object(slave, "api_call", return_value=dict(ATTRS))

    return slave


def make_request(maker, method: str) -> core_api.APIRequest:
    return maker(method, "/devices/old/forward/device", access_level=core_api.ACCESS_LEVEL_ADMIN)


class TestForwardQuery:
    @pytest.mark.parametrize(
        ("query", "path"),
        [
            ({}, "/peripherals"),
            ({"timeout": "30", "override_offline": "true", "override_disabled": "true"}, "/peripherals"),
            ({"timeout": "30", "secrets": "true"}, "/peripherals?secrets=true"),
            ({"from": "1", "a": "x&y"}, "/peripherals?from=1&a=x%26y"),
        ],
    )
    async def test_query(self, query, path, slave, mock_api_request_maker):
        """Should pass on the query, except for the arguments of the forward call itself."""

        request = mock_api_request_maker("GET", "/", access_level=core_api.ACCESS_LEVEL_ADMIN, query=query)
        await devices_api_funcs.slave_device_forward(request, name="old", path="peripherals")
        assert slave.api_call.call_args.args[1] == path


class TestAdd:
    @pytest.mark.parametrize(
        "name, error",
        [
            ("old", {"error": "duplicate-device"}),
            ("master", {"error": "duplicate-device"}),
            ("inverter", {"error": "reserved-prefix", "prefix": "inverter"}),
        ],
    )
    async def test_name_taken(self, slave, mock_api_request_maker, mocker, name, error):
        mocker.patch.object(core_device_attrs, "name", "master")
        mocker.patch.object(Slave, "api_call", return_value={"name": name})
        port_prefixes.reserve("inverter")
        request = mock_api_request_maker("POST", "/devices", access_level=core_api.ACCESS_LEVEL_ADMIN)
        params = {"scheme": "http", "host": "h2", "port": 80, "path": "/", "admin_password": "", "poll_interval": 5}
        with pytest.raises(core_api.APIError) as e:
            await devices_api_funcs.post_slave_devices(request, params)

        assert e.value.status == 400
        assert e.value.to_json() == error
        assert list(slaves_devices.get_all()) == [slave]


class TestForwardRename:
    @pytest.fixture(autouse=True)
    async def taken(self, slave, mocker):
        other = Slave(name="other", scheme="http", host="h2", port=80, path="", admin_password="")
        mocker.patch.dict(slaves_devices._slaves_by_name, {"other": other})
        mocker.patch.object(core_device_attrs, "name", "master")
        port_prefixes.reserve("inverter")

    @pytest.mark.parametrize("online", [True, False])
    @pytest.mark.parametrize("method", ["PATCH", "PUT"])
    @pytest.mark.parametrize(
        "name, error",
        [
            ("other", {"error": "duplicate-device"}),
            ("master", {"error": "duplicate-device"}),
            ("inverter", {"error": "reserved-prefix", "prefix": "inverter"}),
        ],
    )
    async def test_refused(self, slave, mock_api_request_maker, name, error, method, online):
        """Should refuse the name before the slave gets it, or before it is kept for an offline slave."""

        slave._online = online
        request = make_request(mock_api_request_maker, method)
        with pytest.raises(core_api.APIError) as e:
            await devices_api_funcs.slave_device_forward(request, name="old", path="device", params={"name": name})

        assert e.value.status == 400
        assert e.value.to_json() == error
        slave.api_call.assert_not_called()
        assert slave.get_cached_attrs()["name"] == "old"

    @pytest.mark.parametrize("name", ["old", "new"])
    async def test_allowed(self, slave, mock_api_request_maker, name):
        request = make_request(mock_api_request_maker, "PATCH")
        await devices_api_funcs.slave_device_forward(request, name="old", path="device", params={"name": name})
        slave.api_call.assert_called_once()

    async def test_name_of_a_port(self, slave, mock_api_request_maker):
        request = make_request(mock_api_request_maker, "PATCH")
        await devices_api_funcs.slave_device_forward(request, name="old", path="ports/x", params={"name": "other"})
        slave.api_call.assert_called_once()


class TestForwardSensitiveAttrs:
    @pytest.mark.parametrize("path", ["device", "/device", "device/"])
    async def test_get(self, path, slave, mock_api_request_maker):
        """Should hide the Wi-Fi key that an older slave shows."""

        request = make_request(mock_api_request_maker, "GET")
        result = await devices_api_funcs.slave_device_forward(request, name="old", path=path)
        assert result == ATTRS | {"wifi_key": "set"}

    async def test_restore(self, slave, mock_api_request_maker):
        """Should not send the hidden Wi-Fi key back to the slave, which would take it as the new one."""

        request = make_request(mock_api_request_maker, "PATCH")
        params = {"wifi_ssid": "home", "wifi_key": "set", "admin_password": "set"}
        await devices_api_funcs.slave_device_forward(request, name="old", path="device", params=params)
        assert slave.api_call.call_args.args[2] == {"wifi_ssid": "home", "admin_password": "set"}

    @pytest.mark.parametrize("key", ["new-secret", ""])
    async def test_change(self, key, slave, mock_api_request_maker):
        """Should send a new or an empty Wi-Fi key."""

        request = make_request(mock_api_request_maker, "PATCH")
        await devices_api_funcs.slave_device_forward(request, name="old", path="device", params={"wifi_key": key})
        assert slave.api_call.call_args.args[2] == {"wifi_key": key}


async def test_log(slave, mocker, caplog):
    """Should not write the Wi-Fi key of an older slave to the log when it changes or appears."""

    mocker.patch.object(slave, "trigger_update")
    mocker.patch.object(slave, "save")
    slave._poll_started = True
    slave.is_ready.return_value = False  # don't poll the ports
    with caplog.at_level("DEBUG"):
        slave.api_call.return_value = ATTRS | {"wifi_key": "newer-secret"}
        await slave._poll_once()
        slave._cached_attrs.pop("wifi_key")
        await slave._poll_once()
    assert "detected attribute change: wifi_key" in caplog.text
    assert "detected new attribute: wifi_key" in caplog.text
    assert "secret" not in caplog.text


def test_discovered():
    """Should hide the Wi-Fi key of a discovered device."""

    moment = datetime(2026, 1, 1, tzinfo=UTC)
    ap_client = types.SimpleNamespace(mac_address="aa", ip_address="10.0.0.2", hostname="h", moment=moment)
    device = DiscoveredDevice(ap_client, "http", 80, "", "", dict(ATTRS))
    assert device.to_json()["attrs"]["wifi_key"] == "set"
    assert device.attrs["wifi_key"] == "the-secret"
