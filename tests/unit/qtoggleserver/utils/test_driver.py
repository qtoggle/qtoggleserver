import re

from typing import Any

import pytest

from qtoggleserver.utils.driver import DriverMixin, ReservedParamError


class Root(DriverMixin):
    ID_PREFIX = "root"
    BASE_FIELDS = ("name", "label")

    def __init__(self, *, name: str | None = None, label: str = "", **kwargs: Any) -> None:
        super().__init__(name)
        self.label = label


class Driver(Root):
    def __init__(self, *, host: str, options: dict[str, Any] | None = None, **kwargs: Any) -> None:
        self.params_in_init = self.get_params()
        self.driver_in_init = self.get_driver()
        self.host = host
        self.options = options
        super().__init__(**kwargs)


class ClosedDriver(Root):
    """Takes nothing else, so an unexpected argument fails."""

    def __init__(self, *, name: str | None = None, host: str) -> None:
        self.host = host
        super().__init__(name=name)


class TestSplitArgs:
    def test_params_dict(self):
        args = {"id": "x", "driver": "some.Driver", "name": "n", "params": {"host": "h"}}
        assert Driver.split_args(args) == ({"name": "n"}, {"host": "h"})

    def test_flat(self):
        args = {"driver": "some.Driver", "name": "n", "label": "l", "host": "h", "unknown": 1}
        assert Driver.split_args(args) == ({"name": "n", "label": "l"}, {"host": "h", "unknown": 1})

    def test_params_dict_wins_over_flat(self):
        assert Driver.split_args({"host": "flat", "port": 1, "params": {"host": "h"}}) == ({}, {"host": "h", "port": 1})

    def test_leaves_args_unchanged(self):
        args = {"driver": "some.Driver", "host": "flat", "params": {"port": 1}}
        Driver.split_args(args)
        assert args == {"driver": "some.Driver", "host": "flat", "params": {"port": 1}}


class TestCreate:
    def test_records_driver_and_params(self):
        d = Driver.create("alias.Driver", {"name": "n"}, {"host": "h"})
        assert (d.get_name(), d.host) == ("n", "h")
        assert d.get_driver() == "alias.Driver"
        assert d.get_params() == {"host": "h"}

    def test_records_params_that_no_signature_names(self):
        assert Driver.create("some.Driver", {}, {"host": "h", "hots": "typo"}).get_params() == {
            "host": "h",
            "hots": "typo",
        }

    def test_available_during_init(self):
        d = Driver.create("alias.Driver", {}, {"host": "h"})
        assert d.params_in_init == {"host": "h"}
        assert d.driver_in_init == "alias.Driver"

    def test_closed_signature(self):
        d = ClosedDriver.create("some.ClosedDriver", {"name": "n"}, {"host": "h"})
        assert (d.get_name(), d.get_params()) == ("n", {"host": "h"})

    def test_driver_changing_its_params_changes_nothing_else(self):
        params = {"host": "h", "options": {"a": [1]}}
        d = Driver.create("some.Driver", {}, params)
        d.options["a"].append(2)
        assert d.get_params() == params == {"host": "h", "options": {"a": [1]}}

    @pytest.mark.parametrize("name", ["id", "driver", "name", "label", "extra_field"])
    def test_reserved_param(self, name):
        with pytest.raises(ReservedParamError, match=name):
            Driver.create("some.Driver", {"extra_field": 1}, {"host": "h", name: "x"})


class TestID:
    def test_name(self):
        assert Driver.create("some.Driver", {"name": "n"}, {"host": "h"}).get_id() == "n"

    def test_name_wins_over_given_id(self):
        assert Driver.create("some.Driver", {"name": "n"}, {"host": "h"}, id_="root_1").get_id() == "n"

    def test_given_id(self):
        assert Driver.create("some.Driver", {}, {"host": "h"}, id_="root_1").get_id() == "root_1"

    def test_random(self):
        ids = {Driver.create("some.Driver", {}, {"host": "h"}).get_id() for _ in range(10)}
        assert len(ids) == 10
        assert all(re.fullmatch("root_[0-9a-f]{8}", i) for i in ids)


class TestDirectInstance:
    def test_defaults(self):
        d = Driver(host="h")
        assert d.get_driver() == f"{__name__}.Driver"
        assert d.get_params() == {}
