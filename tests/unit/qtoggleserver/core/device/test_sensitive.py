import pytest

from qtoggleserver.core import api as core_api
from qtoggleserver.core.api.funcs import device as device_api_funcs
from qtoggleserver.core.device import attrs as device_attrs


@pytest.fixture
def wifi(mocker):
    """Give the device a Wi-Fi network, and return the calls that change it."""

    config = {"ssid": "home", "psk": "secret", "bssid": "", "bssid_current": "", "signal_strength_current": "-1"}
    get_config = mocker.Mock(return_value=config)
    set_config = mocker.Mock()
    attrdefs = {}
    for name in ("wifi_ssid", "wifi_key", "wifi_bssid"):
        attrdef = device_attrs.ATTRDEFS[name]
        attrdefs[name] = attrdef | {
            "_enabled": True,
            "_getter": attrdef["_getter"] | {"call": get_config},
            "_setter": attrdef["_setter"] | {"call": set_config},
        }
    mocker.patch.object(device_attrs, "ATTRDEFS", attrdefs)
    mocker.patch.object(device_attrs, "load_dynamic_attrdefs", return_value={})
    for cache in ("_schema", "_attrdefs_cache", "_to_json_attrdefs_cache", "_attrs_cache", "_disclosed_attrs_cache"):
        mocker.patch.object(device_attrs, cache, None)

    return set_config


@pytest.fixture
def mock_device(mocker):
    mocker.patch.object(device_api_funcs.core_device, "reset")
    mocker.patch.object(device_api_funcs.core_device, "load")
    mocker.patch.object(device_api_funcs.core_device, "save")
    mocker.patch.object(device_api_funcs.core_device_events, "trigger_update")
    mocker.patch.object(device_api_funcs.main, "loop", create=True)


async def test_wifi_key_hidden(wifi):
    """Should tell only that the Wi-Fi key is set, except to those who ask for the actual value."""

    assert (await device_attrs.to_json())["wifi_key"] == "set"
    assert (await device_attrs.get_attrs())["wifi_key"] == "set"
    assert (await device_attrs.get_attrs(disclose=True))["wifi_key"] == "secret"


async def test_patch_without_key(wifi, mock_device, mock_api_request_maker):
    """Should keep the current Wi-Fi key when only the other settings change."""

    request = mock_api_request_maker("PATCH", "/device", access_level=core_api.ACCESS_LEVEL_ADMIN)
    await device_api_funcs.patch_device(request, {"wifi_bssid": "AA:BB:CC:DD:EE:FF"})
    wifi.assert_called_once_with(ssid="home", psk="secret", bssid="AA:BB:CC:DD:EE:FF")


@pytest.mark.parametrize(("key", "expected"), [("set", "secret"), ("from-old-backup", "from-old-backup")])
async def test_put(key, expected, wifi, mock_device, mock_api_request_maker):
    """Should not restore a hidden Wi-Fi key, but should restore an actual one from a backup of an older version."""

    request = mock_api_request_maker("PUT", "/device", access_level=core_api.ACCESS_LEVEL_ADMIN)
    await device_api_funcs.put_device(request, {"wifi_ssid": "office", "wifi_key": key, "wifi_bssid": ""})
    wifi.assert_called_once_with(ssid="office", psk=expected, bssid="")


async def test_key_not_logged(wifi, caplog):
    """Should not write the Wi-Fi key to the log."""

    with caplog.at_level("DEBUG"):
        await device_attrs.set_attrs({"wifi_key": "new-secret", "wifi_ssid": "office"})
    assert "new-secret" not in caplog.text
    assert "office" in caplog.text
