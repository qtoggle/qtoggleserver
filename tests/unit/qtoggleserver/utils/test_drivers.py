import re

from typing import Any

import pytest

from qtoggleserver import persist
from qtoggleserver.utils.drivers import (
    DriverLoadError,
    DriverManager,
    DriverMixin,
    DuplicateDriverID,
    ReservedParamError,
)


class Root(DriverMixin):
    ID_PREFIX = "root"
    BASE_FIELDS = ("name", "label")

    def __init__(self, *, name: str | None = None, label: str = "", **kwargs: Any) -> None:
        super().__init__()
        self.name = name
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
        assert (d.name, d.host) == ("n", "h")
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
        assert (d.name, d.get_params()) == ("n", {"host": "h"})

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


DRIVER = f"{__name__}.ManagedDriver"


class ManagedDriver(DriverMixin):
    ID_PREFIX = "test"

    def __init__(self, *, size: int = 1) -> None:
        super().__init__()
        if size < 0:
            raise ValueError("negative size")


class Manager(DriverManager[ManagedDriver]):
    def __init__(self) -> None:
        super().__init__("test_drivers")
        self.calls: list[tuple[str, str]] = []

    async def init_instance(self, instance: ManagedDriver) -> None:
        self.calls.append(("init", instance.get_id()))

    async def cleanup_instance(self, instance: ManagedDriver) -> None:
        self.calls.append(("cleanup", instance.get_id()))


def make_args(id_: str | None = "a", **params) -> dict:
    return {"id": id_, "driver": DRIVER, "params": params}


@pytest.fixture
def manager(mock_persist_driver) -> Manager:
    return Manager()


async def get_saved() -> dict:
    return {r.pop("id"): r["params"] for r in await persist.query("test_drivers")}


class TestManagerAdd:
    async def test_ok(self, manager):
        instance = await manager.add(make_args(size=2))

        assert manager.get("a") is instance
        assert list(manager.get_all()) == [instance]
        assert manager.calls == [("init", "a")]
        assert await persist.get("test_drivers", "a") == make_args(size=2)

    async def test_random_id_is_saved(self, manager):
        instance = await manager.add(make_args(None))

        assert instance.get_id().startswith("test_")
        assert list(await get_saved()) == [instance.get_id()]

    async def test_not_saved(self, manager):
        await manager.add(make_args(), persisted_data=False)

        assert manager.get("a")
        assert await get_saved() == {}

    async def test_duplicate(self, manager):
        instance = await manager.add(make_args(size=1))

        with pytest.raises(DuplicateDriverID):
            await manager.add(make_args(size=2))

        assert manager.get("a") is instance
        assert manager.calls == [("init", "a")]
        assert await get_saved() == {"a": {"size": 1}}

    async def test_no_such_driver(self, manager):
        with pytest.raises(DriverLoadError):
            await manager.add({"driver": "does.not.exist"})


class TestManagerRemove:
    async def test_ok(self, manager):
        await manager.add(make_args())
        await manager.remove("a")

        assert manager.get("a") is None
        assert manager.calls == [("init", "a"), ("cleanup", "a")]
        assert await get_saved() == {}

    async def test_keep_saved(self, manager):
        await manager.add(make_args())
        await manager.remove("a", persisted_data=False)

        assert manager.get("a") is None
        assert list(await get_saved()) == ["a"]


class TestManagerReplace:
    async def test_same_id(self, manager):
        old = await manager.add(make_args(size=1))
        new = await manager.replace("a", make_args(size=2))

        assert new is not old
        assert manager.get("a") is new
        assert manager.calls == [("init", "a"), ("cleanup", "a"), ("init", "a")]
        assert await get_saved() == {"a": {"size": 2}}

    async def test_other_id(self, manager):
        await manager.add(make_args(size=1))
        new = await manager.replace("a", make_args("b", size=2))

        assert list(manager.get_all()) == [new]
        assert await get_saved() == {"b": {"size": 2}}

    @pytest.mark.parametrize(
        "args, error",
        [
            (make_args("c", size=-1), ValueError),
            (make_args("b"), DuplicateDriverID),
            ({"driver": "does.not.exist"}, DriverLoadError),
        ],
    )
    async def test_failure_puts_old_one_back(self, manager, args, error):
        await manager.add(make_args(size=1))
        await manager.add(make_args("b", size=5))

        with pytest.raises(error):
            await manager.replace("a", args)

        assert {i.get_id(): i.get_params() for i in manager.get_all()} == {"a": {"size": 1}, "b": {"size": 5}}
        assert await get_saved() == {"a": {"size": 1}, "b": {"size": 5}}

    async def test_old_one_cannot_be_put_back(self, manager, mocker, caplog):
        await manager.add(make_args(size=1))
        mocker.patch.object(manager, "init_instance", side_effect=RuntimeError("broken"))

        with pytest.raises(RuntimeError):
            await manager.replace("a", make_args(size=2))

        assert manager.get("a") is None
        assert 'failed to put "a" back' in caplog.text
        assert await get_saved() == {"a": {"size": 1}}  # it gets another chance at the next start


class TestManagerLoad:
    async def test_ok(self, manager):
        """A bad entry is skipped, and stays saved."""
        for args in (make_args("bad", size=-1), make_args("a", size=2)):
            await persist.replace("test_drivers", args["id"], args)

        await manager.load()

        assert {i.get_id(): i.get_params() for i in manager.get_all()} == {"a": {"size": 2}}
        assert await get_saved() == {"bad": {"size": -1}, "a": {"size": 2}}


class TestManagerCleanup:
    async def test_ok(self, manager):
        await manager.add(make_args("a"))
        await manager.add(make_args("b"))
        await manager.cleanup()

        assert not manager.get_all()
        assert set(await get_saved()) == {"a", "b"}

    async def test_nothing_to_clean_up(self, manager):
        await manager.cleanup()
