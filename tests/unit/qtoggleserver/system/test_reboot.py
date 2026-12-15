from qtoggleserver import system


class TestReboot:
    def test_runs_reboot_cmd(self, mocker):
        mocker.patch.object(system.settings, "debug", False)
        mocker.patch.object(system.settings.system, "reboot_cmd", "fake-reboot")
        spy = mocker.patch("os.system")
        system.reboot()
        spy.assert_called_once_with("fake-reboot")

    def test_does_nothing_in_debug_mode(self, mocker):
        mocker.patch.object(system.settings, "debug", True)
        spy = mocker.patch("os.system")
        system.reboot()
        spy.assert_not_called()

    def test_defaults_to_reboot(self):
        assert system.settings.system.reboot_cmd == "reboot"
