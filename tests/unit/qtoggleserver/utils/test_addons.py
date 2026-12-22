import re

from importlib import metadata

import pytest

from qtoggleserver.utils import addons


class TestGetOutdatedVersion:
    @pytest.mark.parametrize("version", ["1.11.0", "1.9.12", "1.11.99", "0.0.1", "1.12", "1.11.0b3"])
    def test_outdated(self, version, mocker):
        mocker.patch.object(metadata, "version", return_value=version)
        assert addons.get_outdated_version("some-addon", "1.12.1") == version

    @pytest.mark.parametrize("version", ["1.12.1", "1.12.10", "1.100.0", "2.0", "1.12.1b1", "1.12.1+local", "0.0.0"])
    def test_new_enough(self, version, mocker):
        """Should accept newer versions, prereleases of the oldest one, and add-ons that run from source."""

        mocker.patch.object(metadata, "version", return_value=version)
        assert addons.get_outdated_version("some-addon", "1.12.1") is None

    def test_trailing_zeros(self, mocker):
        mocker.patch.object(metadata, "version", return_value="1.12")
        assert addons.get_outdated_version("some-addon", "1.12.0") is None

    def test_not_installed(self):
        assert addons.get_outdated_version("no-such-addon-at-all", "1.0.0") is None


def test_get_requirements(mocker):
    """Should list only the add-ons that are installed and too old."""

    versions = {"addon-a": "1.0.0", "addon-b": "2.0.0"}

    def version(package: str) -> str:
        try:
            return versions[package]
        except KeyError:
            raise metadata.PackageNotFoundError(package) from None

    mocker.patch.object(metadata, "version", side_effect=version)
    entries = {f"qtoggleserver.{n}": (f"addon-{n}", "1.5.0") for n in "abc"}
    mocker.patch.dict(addons.MIN_VERSIONS, entries, clear=True)
    assert addons.get_requirements() == ["addon-a==1.5.0"]


def test_min_versions_format():
    for module, (package, version) in addons.MIN_VERSIONS.items():
        assert module.startswith("qtoggleserver.") and package.startswith("qtoggleserver-")
        assert re.fullmatch(r"\d+\.\d+\.\d+", version)
