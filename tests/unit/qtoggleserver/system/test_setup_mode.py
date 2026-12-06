import subprocess

import pytest

from qtoggleserver import system


@pytest.fixture(autouse=True)
def reset_cache(mocker):
    mocker.patch.object(system, "_setup_mode_cache", None)


class TestIsSetupMode:
    def test_false_without_command(self, mocker):
        mocker.patch.object(system.settings.system, "setup_mode_cmd", None)
        spy = mocker.patch("subprocess.check_call")
        assert system.is_setup_mode() is False
        spy.assert_not_called()

    def test_runs_command(self, mocker):
        mocker.patch.object(system.settings.system, "setup_mode_cmd", "check")
        mocker.patch("subprocess.check_call")
        assert system.is_setup_mode() is True

    def test_false_when_command_fails(self, mocker):
        mocker.patch.object(system.settings.system, "setup_mode_cmd", "check")
        mocker.patch("subprocess.check_call", side_effect=subprocess.CalledProcessError(1, "check"))
        assert system.is_setup_mode() is False

    def test_reuses_answer_for_a_few_seconds(self, mocker):
        mocker.patch.object(system.settings.system, "setup_mode_cmd", "check")
        spy = mocker.patch("subprocess.check_call")
        clock = mocker.patch("time.monotonic", return_value=100.0)

        assert system.is_setup_mode() is True
        clock.return_value = 100.0 + system.SETUP_MODE_CACHE_TIME - 0.1
        spy.side_effect = subprocess.CalledProcessError(1, "check")
        assert system.is_setup_mode() is True
        assert spy.call_count == 1

        clock.return_value = 100.0 + system.SETUP_MODE_CACHE_TIME
        assert system.is_setup_mode() is False
        assert spy.call_count == 2
