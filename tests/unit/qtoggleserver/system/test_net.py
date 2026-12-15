import pytest

from qtoggleserver.system import net


@pytest.fixture
def wifi_config(mocker):
    mocker.patch.object(net.settings.system.net.wifi, "get_cmd", "get")

    def config(rssi: str) -> dict[str, str]:
        result = {"ssid": "home", "psk": "", "bssid": "", "bssid_current": "", "rssi_current": rssi}
        mocker.patch.object(net, "run_get_cmd", return_value=result)
        return net.get_wifi_config()

    return config


class TestGetWifiConfig:
    @pytest.mark.parametrize(("rssi", "strength"), [("-45", "3"), ("-55", "2"), ("-65", "1"), ("-80", "0")])
    def test_signal_strength(self, wifi_config, rssi, strength):
        assert wifi_config(rssi)["signal_strength_current"] == strength

    def test_no_connection(self, wifi_config):
        assert wifi_config("")["signal_strength_current"] == "-1"
