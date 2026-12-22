import pytest

from qtoggleserver.utils import dynload


class TestLoadAttr:
    def test_loads_existing_attr(self):
        cls = dynload.load_attr("tests.unit.qtoggleserver.mock.peripherals.MockPeripheral")

        from tests.unit.qtoggleserver.mock.peripherals import MockPeripheral

        assert cls is MockPeripheral

    def test_no_such_module_raises_no_such_module(self):
        with pytest.raises(dynload.NoSuchModule) as exc_info:
            dynload.load_attr("tests.unit.qtoggleserver.mock.no_such_module.SomeClass")

        assert isinstance(exc_info.value, dynload.DynloadError)

    def test_no_such_attr_raises_no_such_attribute(self):
        with pytest.raises(dynload.NoSuchAttribute) as exc_info:
            dynload.load_attr("tests.unit.qtoggleserver.mock.peripherals.NoSuchClass")

        assert isinstance(exc_info.value, dynload.DynloadError)


class TestOutdatedAddon:
    @pytest.fixture(autouse=True)
    def min_versions(self, mocker):
        entry = {"tests.unit.qtoggleserver.mock": ("some-addon", "1.12.0")}
        mocker.patch.dict("qtoggleserver.utils.addons.MIN_VERSIONS", entry, clear=True)

    def test_refused(self, mocker):
        """Should refuse to load a driver of an add-on that is too old, and tell what to do."""

        mocker.patch("qtoggleserver.utils.addons.metadata.version", return_value="1.11.0")
        with pytest.raises(dynload.OutdatedAddon, match="some-addon 1.11.0 is too old .* upgrade it to 1.12.0"):
            dynload.load_attr("tests.unit.qtoggleserver.mock.peripherals.MockPeripheral")

    def test_loaded(self, mocker):
        """Should load a driver of an add-on that is new enough."""

        mocker.patch("qtoggleserver.utils.addons.metadata.version", return_value="1.12.0")
        assert dynload.load_attr("tests.unit.qtoggleserver.mock.peripherals.MockPeripheral")

    def test_other_module(self, mocker):
        """Should not check a module that only starts with the same text."""

        entry = {"tests.unit.qtoggleserver.moc": ("some-addon", "1.12.0")}
        mocker.patch.dict("qtoggleserver.utils.addons.MIN_VERSIONS", entry, clear=True)
        mocker.patch("qtoggleserver.utils.addons.metadata.version", return_value="1.11.0")
        assert dynload.load_attr("tests.unit.qtoggleserver.mock.peripherals.MockPeripheral")
