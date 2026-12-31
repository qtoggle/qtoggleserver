import re

from importlib.metadata import EntryPoint, EntryPoints
from typing import Annotated, Any

import pytest

from qtoggleserver import persist
from qtoggleserver.core.drivers import (
    DriverLoadError,
    DriverManager,
    DriverMixin,
    DriverProfile,
    DriverProfileError,
    DriverProfileInUse,
    DuplicateDriverID,
    InvalidParamError,
    ReservedParamError,
    UnavailableMixin,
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

    @pytest.mark.parametrize("name", ["id", "driver", "name", "label"])
    def test_reserved_param(self, name):
        with pytest.raises(ReservedParamError, match=name):
            Driver.create("some.Driver", {}, {"host": "h", name: "x"})


class TestID:
    def test_given_id(self):
        assert Driver.create("some.Driver", {}, {"host": "h"}, id_="root_1").get_id() == "root_1"

    def test_random(self):
        ids = {Driver.create("some.Driver", {}, {"host": "h"}).get_id() for _ in range(10)}
        assert len(ids) == 10
        assert all(re.fullmatch("root_[0-9a-f]{8}", i) for i in ids)

    def test_set_by_class(self):
        class OnlyOne(Root):
            _id = "only-one"

        assert OnlyOne().get_id() == "only-one"


type JSONDict = dict[str, Any]


class TestParamsAttrdef:
    """`make()` gives the definitions of the params of a driver with this constructor and these `PARAMS`."""

    @staticmethod
    def make(init, params=None, base=Root) -> dict:
        attrdef = type("Some", (base,), {"__init__": init, "PARAMS": params or {}}).get_params_attrdef()
        assert attrdef["type"] == "object"
        return attrdef["properties"]

    def test_hints(self):
        def init(
            self,
            a: bool,
            b: int,
            c: float,
            d: str,
            e: list[int],
            f: dict[str, list[str]],
            g: str | None,
            h: int | str,
            i: bool | int | None,
        ) -> None:
            pass

        integer = {"type": "number", "integer": True}
        assert self.make(init) == {
            name: attrdef | {"required": True}
            for name, attrdef in {
                "a": {"type": "boolean"},
                "b": integer,
                "c": {"type": "number"},
                "d": {"type": "string"},
                "e": {"type": "list", "items": integer},
                "f": {"type": "object", "values": {"type": "list", "items": {"type": "string"}}},
                "g": {"type": "string", "nullable": True},
                "h": {"type": "union", "variants": [integer, {"type": "string"}]},
                "i": {"type": "union", "variants": [{"type": "boolean"}, integer], "nullable": True},
            }.items()
        }

    def test_defaults(self):
        def init(self, *, a: int = 5, b: str = "", c: bool = False, d: str | None = None) -> None:
            pass

        assert self.make(init) == {
            "a": {"type": "number", "integer": True, "default": 5},
            "b": {"type": "string", "default": ""},
            "c": {"type": "boolean", "default": False},
            "d": {"type": "string", "nullable": True},
        }

    @pytest.mark.parametrize(
        "hint, attrdef",
        [
            (dict, {}),
            (list, {}),
            (Any, {}),
            (dict[str, Any], {"type": "object", "values": {}}),
            (list[dict], {"type": "list", "items": {}}),
            (JSONDict, {"type": "object", "values": {}}),
            (int | dict, {"type": "union", "variants": [{"type": "number", "integer": True}, {}]}),
            ("NoSuchType", {}),
            (bytes, {}),
            (Annotated[int, {}], {}),
        ],
    )
    def test_undescribed(self, hint, attrdef):
        def init(self, *, b=None) -> None:
            pass

        init.__annotations__["b"] = hint
        assert self.make(init) == {"b": attrdef}
        assert self.make(init, {"b": {"type": "string"}})["b"] == {"type": "string"}

    def test_no_hint(self):
        def init(self, a) -> None:
            pass

        assert self.make(init) == {"a": {"required": True}}

    def test_parents(self):
        """The base fields aren't params, even when a driver takes them itself."""

        class Parent(Root):
            PARAMS = {"host": {"display_name": "Host", "description": "parent"}}

            def __init__(self, *, host: str, port: int = 1, **kwargs) -> None:
                pass

        def init(self, *, name: str, port: int = 2, **kwargs) -> None:
            pass

        assert self.make(init, {"host": {"description": "child"}}, Parent) == {
            "port": {"type": "number", "integer": True, "default": 2},
            "host": {"type": "string", "required": True, "display_name": "Host", "description": "child"},
        }

    def test_closed_signature_hides_params_of_parents(self, caplog):
        def init(self, *, name: str | None = None, size: int) -> None:
            pass

        class Parent(Root):
            PARAMS = {"host": {"display_name": "Host"}}

            def __init__(self, *, host: str, **kwargs) -> None:
                pass

        assert list(self.make(init, base=Parent)) == ["size"]
        assert not caplog.records

    def test_mixin_before_base_class(self):
        class Mixin:
            def __init__(self, *, unit: int, **kwargs) -> None:
                pass

        class Combined(Mixin, Root):
            pass

        assert list(Combined.get_params_attrdef()["properties"]) == ["unit"]

    def test_params_type_replaces_hint(self):
        def init(self, *, a: dict[str, Any] | None = None, b: int = 3) -> None:
            pass

        properties = {"x": {"type": "number", "required": True}}
        assert self.make(init, {"a": {"type": "object", "properties": properties}, "b": {"type": "string"}}) == {
            "a": {"type": "object", "properties": properties, "nullable": True},
            "b": {"type": "string", "default": 3},
        }

    def test_params_add_inner_part(self):
        def init(self, *, a: dict[str, dict[str, Any]]) -> None:
            pass

        values = {"type": "object", "properties": {"x": {"type": "number"}}}
        assert self.make(init, {"a": {"values": values}}) == {
            "a": {"type": "object", "values": values, "required": True}
        }

    def test_params_callable(self):
        class Parent(Root):
            LIMIT = 1
            PARAMS = {"a": {"default": lambda cls: cls.LIMIT}}

            def __init__(self, *, a: int = -1) -> None:
                pass

        class Child(Parent):
            LIMIT = 2

        assert Parent.get_params_attrdef()["properties"]["a"]["default"] == 1
        assert Child.get_params_attrdef()["properties"]["a"]["default"] == 2

    def test_params_none_leaves_param_out(self):
        def init(self, *, a: int, b: dict) -> None:
            pass

        assert list(self.make(init, {"b": None})) == ["a"]

    def test_params_unknown_name(self, caplog):
        def init(self, *, password: str) -> None:
            pass

        assert self.make(init, {"passwrod": {"sensitive": True}}) == {"password": {"type": "string", "required": True}}
        assert "Some describes param passwrod, which Some doesn't take" in caplog.text

    def test_changing_the_result_changes_nothing_else(self):
        params = {"a": {"choices": [{"value": 1}]}}

        def init(self, *, a: int) -> None:
            pass

        self.make(init, params)["a"]["choices"].clear()
        assert params == {"a": {"choices": [{"value": 1}]}}


class TestCheckParams:
    def test_ok(self):
        ClosedDriver.check_params({"host": "h"})

    @pytest.mark.parametrize(
        "params, reason, name",
        [({}, "missing", "host"), ({"host": 1}, "invalid", "host"), ({"host": "h", "x": 1}, "unexpected", "x")],
    )
    def test_wrong(self, params, reason, name):
        with pytest.raises(InvalidParamError) as e:
            ClosedDriver.check_params(params)
        assert (e.value.reason, e.value.name) == (reason, name)

    @pytest.mark.parametrize(
        "params, error",
        [
            ({"host": "h", "ports": 5}, None),
            ({"host": "h", "ports": None, "options": {"a": [1, None]}}, None),
            ({"host": 1, "ports": 5}, ("invalid", "host")),
            ({"host": "h"}, ("missing", "ports")),
            ({"host": "h", "ports": 5, "x": 1}, ("unexpected", "x")),
            ({"host": "h", "ports": 5, "options": 1}, ("invalid", "options")),
        ],
    )
    def test_partly_described(self, params, error):
        """Only what isn't described takes anything."""

        class Partial(Root):
            def __init__(self, *, host: str, ports: dict, options: dict[str, Any] | None = None) -> None:
                pass

        if not error:
            Partial.check_params(params)
            return
        with pytest.raises(InvalidParamError) as e:
            Partial.check_params(params)
        assert (e.value.reason, e.value.name) == error


class TestInnerDefaults:
    class Reader(Root):
        PARAMS = {
            "read": {
                "type": "object",
                "properties": {"url": {"type": "string"}, "method": {"type": "string", "default": "GET"}},
            }
        }

        def __init__(self, *, read: dict[str, Any] | None = None, timeout: int = 5, **kwargs) -> None:
            self.read = read
            self.timeout = timeout
            super().__init__(**kwargs)

    class SlowReader(Reader):
        def __init__(self, **kwargs) -> None:
            super().__init__(timeout=60, **kwargs)

    def test_filled_in(self):
        """The driver gets the defaults, but they aren't recorded, so that they may change later."""
        d = self.Reader.create("some.Reader", {}, {"read": {"url": "u"}})
        assert d.read == {"url": "u", "method": "GET"}
        assert d.get_params() == {"read": {"url": "u"}}

    def test_missing_params_are_left_to_the_constructor(self):
        """Passing them would clash with the ones that a driver sets for its parent."""
        d = self.SlowReader.create("some.SlowReader", {}, {})
        assert (d.read, d.timeout) == (None, 60)


class TestDirectInstance:
    def test_defaults(self):
        d = Driver(host="h")
        assert d.get_driver() == f"{__name__}.Driver"
        assert d.get_params() == {}


DRIVER = f"{__name__}.ManagedDriver"


class ManagedDriver(DriverMixin):
    DISPLAY_NAME = "Managed Driver"
    DESCRIPTION = "A driver for tests."
    ID_PREFIX = "test"

    def __init__(self, *, size: int = 1) -> None:
        super().__init__()
        if size < 0:
            raise ValueError("negative size")


class SecretDriver(ManagedDriver):
    PARAMS = {"key": {"sensitive": True}}

    def __init__(self, *, key: str = "", **kwargs: Any) -> None:
        super().__init__(**kwargs)


class UndescribedDriver(ManagedDriver):
    PARAMS = {"size": {"default": lambda cls: cls.NO_SUCH_THING}}


class UnavailableDriver(UnavailableMixin, ManagedDriver):
    pass


class Manager(DriverManager[ManagedDriver]):
    UNAVAILABLE_CLASS = UnavailableDriver

    def __init__(self) -> None:
        super().__init__("test-driver", entry_point_group="qtoggleserver.test")
        self.calls: list[tuple[str, str]] = []

    async def init_instance(self, instance: ManagedDriver) -> None:
        self.calls.append(("init", instance.get_id()))

    async def cleanup_instance(self, instance: ManagedDriver) -> None:
        self.calls.append(("cleanup", instance.get_id()))

    async def trigger_update(self, instance: ManagedDriver) -> None:
        self.calls.append(("update", instance.get_id()))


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

    async def test_random_id_is_taken(self, manager, mocker):
        """Should make another random id, rather than replace the instance that has the first one."""

        mocker.patch("qtoggleserver.core.drivers.secrets.token_hex", side_effect=["1", "1", "1", "2"])

        first = await manager.add(make_args(None))
        second = await manager.add(make_args(None))

        assert [first.get_id(), second.get_id()] == ["test_1", "test_2"]
        assert list(manager.get_all()) == [first, second]

    async def test_not_saved(self, manager):
        await manager.add(make_args(), persisted_data=False)

        assert manager.get("a")
        assert await get_saved() == {}

    async def test_duplicate(self, manager, mocker):
        """Should refuse an id that is in use, before creating an instance that nothing would clean up."""

        instance = await manager.add(make_args(size=1))
        create = mocker.spy(ManagedDriver, "create")

        with pytest.raises(DuplicateDriverID, match="test a already exists"):
            await manager.add(make_args(size=2))

        create.assert_not_called()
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

        assert manager.get("a").get_error() == "broken"
        assert 'failed to load "' in caplog.text
        assert await get_saved() == {"a": {"size": 1}}  # it gets another chance at the next start


class TestManagerLoad:
    async def test_ok(self, manager):
        """A bad entry doesn't stop the others, and stays saved."""
        for args in (make_args("bad", size=-1), make_args("a", size=2)):
            await persist.replace("test_drivers", args["id"], args)

        await manager.load()

        assert {i.get_id(): i.get_error() for i in manager.get_all()} == {"bad": "negative size", "a": None}
        assert await get_saved() == {"bad": {"size": -1}, "a": {"size": 2}}

    async def test_wrong_params(self, manager, caplog):
        """They were right once, so they still load."""
        await persist.replace("test_drivers", "a", make_args("a", size=True))

        await manager.load()

        assert manager.get("a")
        assert f'driver "{DRIVER}" got wrong params: invalid param size' in caplog.text


class TestManagerUnavailable:
    """What can't be created is kept, so that users can see it, fix it or remove it."""

    MISSING = {"id": "a", "driver": "does.not.Exist", "params": {"host": "h", "count": 3, "key": "secret"}}

    @pytest.fixture
    async def missing(self, manager) -> UnavailableDriver:
        await persist.replace("test_drivers", "a", self.MISSING)
        await manager.load()
        return manager.get("a")

    async def test_missing_driver(self, manager, missing):
        assert missing.get_driver() == "does.not.Exist"
        assert missing.get_driver_display_name() == "Exist"
        assert "does.not.Exist" in missing.get_error()
        assert manager.calls == []

    async def test_not_a_driver_path(self, manager):
        await persist.replace("test_drivers", "a", {"driver": "no_dot", "params": {}})
        await manager.load()

        assert manager.get("a").get_error()
        assert (await manager.restore({"id": "b", "driver": "no_dot", "params": {}}, {})).get_error()

    async def test_driver_with_wrong_description(self, manager):
        driver = f"{__name__}.UndescribedDriver"
        await persist.replace("test_drivers", "a", {"driver": driver, "params": {"size": 1}})
        await manager.load()

        assert manager.get("a").get_error()
        assert manager.get("a").get_params(hide_sensitive=True) == {"size": None}

    async def test_missing_driver_hides_all_params(self, missing):
        assert missing.get_params() == self.MISSING["params"]
        assert missing.get_params(hide_sensitive=True) == {"host": "set", "count": None, "key": "set"}

    async def test_known_driver_hides_only_secrets(self, manager):
        driver = f"{__name__}.SecretDriver"
        await persist.replace("test_drivers", "a", {"driver": driver, "params": {"key": "secret", "size": -1}})
        await manager.load()

        assert manager.get("a").get_params(hide_sensitive=True) == {"key": "set", "size": -1}

    async def test_remove(self, manager, missing):
        await manager.remove("a")

        assert manager.get("a") is None
        assert manager.calls == []
        assert await get_saved() == {}

    async def test_id_is_taken(self, manager, missing):
        with pytest.raises(DuplicateDriverID):
            await manager.add(make_args("a"))

        assert await get_saved() == {"a": self.MISSING["params"]}

    async def test_fix(self, manager):
        await persist.replace("test_drivers", "a", make_args(size=-1))
        await manager.load()
        await manager.replace("a", make_args(size=2))

        assert manager.get("a").get_error() is None
        assert await get_saved() == {"a": {"size": 2}}

    async def test_failed_fix(self, manager, missing):
        with pytest.raises(ValueError):
            await manager.replace("a", make_args(size=-1))

        assert manager.get("a").get_driver() == "does.not.Exist"
        assert await get_saved() == {"a": self.MISSING["params"]}

    async def test_restore(self, manager):
        instance = await manager.restore(self.MISSING, {})

        assert instance.get_error()
        assert await get_saved() == {"a": self.MISSING["params"]}

    async def test_restore_hidden(self, manager):
        """A value that this device doesn't know stays as it is, since "set" may be the actual one."""

        args = self.MISSING | {"params": {"host": "set", "count": None, "key": "set"}}
        await manager.restore(args, {"host": "h", "count": 3})

        assert await get_saved() == {"a": {"host": "h", "count": 3, "key": "set"}}

    async def test_restore_duplicate(self, manager, missing):
        with pytest.raises(DuplicateDriverID):
            await manager.restore(self.MISSING, {})


class ProfiledDriver(ManagedDriver):
    PARAMS = {"password": {"sensitive": True}}

    def __init__(self, *, host: str, password: str = "", options: dict[str, int] | None = None, **kwargs: Any) -> None:
        super().__init__(**kwargs)
        self.taken = (host, password, options)


class ProfiledSubclass(ProfiledDriver):
    pass


PROFILED = f"{__name__}.ProfiledDriver"


class TestManagerProfiles:
    PROFILE = {"id": "p", "driver": PROFILED, "display_name": "Home", "params": {"host": "h", "password": "secret"}}

    @pytest.fixture
    async def profile(self, manager) -> DriverProfile:
        return await manager.add_profile(self.PROFILE)

    @staticmethod
    def make_args(profile: str | None = "p", driver: str = PROFILED, **params: Any) -> dict:
        return {"id": "a", "driver": driver, "profile_id": profile, "params": params}

    async def test_add_and_load(self, manager, profile):
        await manager.load()

        (loaded,) = manager.get_all_profiles()
        assert loaded is not profile
        assert loaded.to_persisted() | {"id": loaded.get_id()} == self.PROFILE
        assert loaded.get_params(hide_sensitive=True) == {"host": "h", "password": "set"}

    async def test_random_id(self, manager):
        profile = await manager.add_profile({"driver": PROFILED})

        assert re.fullmatch("profile_[0-9a-f]{8}", profile.get_id())
        assert profile.get_params() == {}  # any param may be missing

    async def test_duplicate_id(self, manager, profile):
        with pytest.raises(DuplicateDriverID):
            await manager.add_profile(self.PROFILE)

    @pytest.mark.parametrize("params", [{"host": 1}, {"color": "red"}])
    async def test_wrong_params(self, manager, params):
        with pytest.raises(InvalidParamError):
            await manager.add_profile({"driver": PROFILED, "params": params})

        assert not manager.get_all_profiles()

    async def test_missing_driver(self, manager):
        """Should load it, and count all its params as secrets."""

        with pytest.raises(DriverLoadError):
            await manager.add_profile({"driver": "does.not.Exist"})

        await persist.replace("test_driver_profiles", "p", self.PROFILE | {"driver": "does.not.Exist"})
        await persist.replace("test_driver_profiles", "bad", {})
        await manager.load()

        (profile,) = manager.get_all_profiles()
        assert profile.get_params(hide_sensitive=True) == {"host": "set", "password": "set"}

    async def test_merge(self, manager, profile):
        instance = await manager.add(self.make_args(password="own", size=2))

        assert instance.taken == ("h", "own", None)
        assert instance.get_params() == {"password": "own", "size": 2}
        assert instance.get_profile_id() == "p"

    async def test_objects_are_not_merged(self, manager):
        await manager.add_profile({"id": "p", "driver": PROFILED, "params": {"host": "h", "options": {"a": 1, "b": 2}}})
        instance = await manager.add(self.make_args(options={"a": 3}))

        assert instance.taken == ("h", "", {"a": 3})

    async def test_only_own_params_are_saved(self, manager, profile):
        await manager.add(self.make_args(size=2))

        assert await persist.query("test_drivers") == [
            {"id": "a", "driver": PROFILED, "profile_id": "p", "params": {"size": 2}}
        ]

        restarted = Manager()
        await restarted.load()
        assert restarted.get("a").taken == ("h", "secret", None)

    async def test_no_profile_is_not_saved(self, manager):
        """Versions that don't know profiles would take it for a param."""

        await manager.add(self.make_args(profile=None, host="h"))

        assert "profile_id" not in (await persist.query("test_drivers"))[0]

    async def test_check_merged_params(self, manager, profile):
        await manager.add_profile({"id": "empty", "driver": PROFILED})

        manager.check_params(self.make_args())
        with pytest.raises(InvalidParamError, match="missing param host"):
            manager.check_params(self.make_args("empty"))

    @pytest.mark.parametrize(
        "args, error",
        [
            (make_args("gone"), "There is no profile gone"),
            (make_args("p", DRIVER), "The profile Home (p) is for another driver"),
            (make_args("p", f"{__name__}.ProfiledSubclass"), "The profile Home (p) is for another driver"),
        ],
    )
    async def test_wrong_profile(self, manager, profile, args, error):
        """Should refuse a new instance, but keep a saved one, with its profile."""

        with pytest.raises(DriverProfileError, match=re.escape(error)):
            manager.check_params(args)
        with pytest.raises(DriverProfileError):
            await manager.add(args)

        saved = {k: v for k, v in args.items() if k != "id"}
        await persist.replace("test_drivers", "a", saved)
        await manager.load()

        assert manager.get("a").get_error() == error
        assert manager.get("a").to_persisted() == saved

    async def test_other_path_of_the_same_driver(self, manager, profile, monkeypatch):
        monkeypatch.setitem(globals(), "Alias", ProfiledDriver)
        instance = await manager.add(self.make_args(driver=f"{__name__}.Alias"))

        assert instance.taken[0] == "h"

    async def test_replace_failure_keeps_profile(self, manager, profile):
        await manager.add(self.make_args())
        with pytest.raises(ValueError):
            await manager.replace("a", self.make_args(size=-1))

        assert manager.get("a").get_profile_id() == "p"
        assert manager.get("a").taken[0] == "h"


class TestManagerChangeProfile:
    """Two instances use profile `p`: `plain` as it is, and `own` with a host of its own."""

    @pytest.fixture(autouse=True)
    async def instances(self, manager) -> None:
        await manager.add_profile({"id": "p", "driver": PROFILED, "display_name": "Home", "params": {"host": "h"}})
        await manager.add_profile({"id": "other", "driver": PROFILED, "params": {"host": "h"}})
        for id_, profile, params in (("plain", "p", {}), ("own", "p", {"host": "mine"}), ("unrelated", "other", {})):
            await manager.add({"id": id_, "driver": PROFILED, "profile_id": profile, "params": params})
        manager.calls.clear()

    async def test_rebuilds_only_what_changes(self, manager):
        before = {i.get_id(): i for i in manager.get_all()}
        await manager.update_profile("p", {"params": {"host": "new"}})

        assert manager.calls == [("cleanup", "plain"), ("init", "plain"), ("update", "plain")]
        assert manager.get("plain").taken[0] == "new"
        assert manager.get("plain").get_profile_id() == "p"
        assert manager.get("own") is before["own"]
        assert manager.get_profile("p").get_display_name() == "Home"
        assert (await persist.get("test_driver_profiles", "p"))["params"] == {"host": "new"}

    async def test_rename_rebuilds_nothing(self, manager):
        await manager.update_profile("p", {"display_name": "Garden"})

        assert manager.calls == []
        assert (await persist.get("test_driver_profiles", "p"))["display_name"] == "Garden"

    async def test_required_param_is_needed(self, manager):
        with pytest.raises(DriverProfileInUse, match="missing param host") as e:
            await manager.update_profile("p", {"params": {}})

        assert e.value.instances == [manager.get("plain")]
        assert manager.calls == []
        assert manager.get_profile("p").get_params() == {"host": "h"}
        assert (await persist.get("test_driver_profiles", "p"))["params"] == {"host": "h"}

    async def test_required_param_that_all_set_themselves(self, manager):
        await manager.remove("plain")
        await manager.update_profile("p", {"params": {}})

        assert manager.get("own").taken[0] == "mine"

    async def test_wrong_param(self, manager):
        with pytest.raises(InvalidParamError):
            await manager.update_profile("p", {"params": {"host": 1}})

        assert manager.get_profile("p").get_params() == {"host": "h"}

    async def test_already_wrong_instance_blocks_nothing(self, manager):
        await manager.add({"id": "wrong", "driver": PROFILED, "profile_id": "p", "params": {"size": True}})
        await manager.update_profile("p", {"params": {"host": "new"}})

        assert manager.get("wrong").taken[0] == "new"

    async def test_failure_does_not_stop_the_others(self, manager):
        """Should tell about the failed instance, and bring it back once the profile is right again."""

        await manager.add({"id": "later", "driver": PROFILED, "profile_id": "p", "params": {}})
        manager.calls.clear()
        await manager.add({"id": "size", "driver": PROFILED, "profile_id": "p", "params": {"size": 1}})
        await manager.update_profile("p", {"params": {"host": "new", "size": -1}})

        assert manager.get("plain").get_error() == manager.get("later").get_error() == "negative size"
        assert ("update", "plain") in manager.calls
        assert manager.get("size").taken[0] == "new"

        await manager.update_profile("p", {"params": {"host": "new"}})
        assert manager.get("plain").get_error() is None

    async def test_missing_driver(self, manager):
        """Should allow only a rename, since nobody can check the params."""

        await persist.replace("test_driver_profiles", "gone", {"driver": "does.not.Exist", "params": {"a": 1}})
        restarted = Manager()
        await restarted.load()

        await restarted.update_profile("gone", {"display_name": "Gone"})
        with pytest.raises(DriverLoadError):
            await restarted.update_profile("gone", {"params": {"a": 2}})
        assert restarted.get_profile("gone").get_params() == {"a": 1}

    async def test_remove(self, manager):
        with pytest.raises(DriverProfileInUse) as e:
            await manager.remove_profile("p")
        assert [i.get_id() for i in e.value.instances] == ["plain", "own"]

        for id_ in ("plain", "own"):
            await manager.remove(id_)
        await manager.remove_profile("p")

        assert manager.get_profile("p") is None
        assert await persist.get("test_driver_profiles", "p") is None

    async def test_remove_used_by_unavailable(self, manager):
        """An instance that can't run now may do so later."""

        await persist.replace("test_drivers", "gone", {"driver": "does.not.Exist", "profile_id": "other", "params": {}})
        restarted = Manager()
        await restarted.load()
        await restarted.remove("unrelated", persisted_data=False)

        with pytest.raises(DriverProfileInUse):
            await restarted.remove_profile("other")


class TestManagerMatchingInstances:
    """The profile has the same host and password as `a` and `b`."""

    PARAMS = {"host": "h", "password": "secret"}

    @pytest.fixture(autouse=True)
    async def instances(self, manager) -> None:
        await manager.add_profile({"id": "p", "driver": PROFILED, "params": self.PARAMS})
        for id_, driver, profile, params in (
            ("a", PROFILED, None, self.PARAMS),
            ("b", PROFILED, None, self.PARAMS | {"size": 2}),
            ("other-secret", PROFILED, None, self.PARAMS | {"password": "x"}),
            ("missing", PROFILED, None, {"host": "h"}),
            ("profiled", PROFILED, "p", self.PARAMS),
            ("other-driver", f"{__name__}.ProfiledSubclass", None, self.PARAMS),
        ):
            await manager.add({"id": id_, "driver": driver, "profile_id": profile, "params": params})
        manager.calls.clear()

    async def test_match(self, manager):
        assert [i.get_id() for i in manager.get_matching_instances("p")] == ["a", "b"]

    async def test_empty_profile(self, manager):
        await manager.add_profile({"id": "empty", "driver": PROFILED})

        assert manager.get_matching_instances("empty") == []

    async def test_use(self, manager):
        """Should drop the own copies without touching what runs, and load the same params later."""

        before = manager.get("b")
        await manager.use_profile("p", [before])

        assert manager.calls == [("update", "b")]
        assert manager.get("b") is before
        assert before.get_params() == {"size": 2}
        assert await persist.get("test_drivers", "b") == {
            "id": "b",
            "driver": PROFILED,
            "profile_id": "p",
            "params": {"size": 2},
        }
        assert [i.get_id() for i in manager.get_matching_instances("p")] == ["a"]

        restarted = Manager()
        await restarted.load()
        assert restarted.get("b").taken == before.taken


class TestManagerCleanup:
    async def test_ok(self, manager):
        await manager.add(make_args("a"))
        await manager.add(make_args("b"))
        await manager.cleanup()

        assert not manager.get_all()
        assert set(await get_saved()) == {"a", "b"}

    async def test_nothing_to_clean_up(self, manager):
        await manager.cleanup()


class UnnamedDriver(ManagedDriver):
    pass


class OddDefaultDriver(DriverMixin):
    def __init__(self, *, size: int = object()) -> None:
        super().__init__()


class TestManagerGetDrivers:
    DRIVER_INFO = {
        "driver": DRIVER,
        "display_name": "Managed Driver",
        "description": "A driver for tests.",
        "params": {
            "type": "object",
            "properties": {"size": {"type": "number", "integer": True, "default": 1}},
        },
    }

    @pytest.fixture
    def list_entry_points(self, mocker):
        def list_(**entry_points: str) -> None:
            eps = [EntryPoint(name, value, "qtoggleserver.test") for name, value in entry_points.items()]
            get = mocker.patch("importlib.metadata.entry_points", side_effect=lambda group: EntryPoints(eps))
            list_.get = get

        return list_

    async def test_registered(self, manager, list_entry_points):
        list_entry_points()
        assert manager.register_driver(ManagedDriver) is ManagedDriver
        assert await manager.get_drivers() == [self.DRIVER_INFO]

    async def test_listed(self, manager, list_entry_points):
        list_entry_points(managed=f"{__name__}:ManagedDriver")
        assert await manager.get_drivers() == [self.DRIVER_INFO]
        list_entry_points.get.assert_called_once_with(group="qtoggleserver.test")

    async def test_used(self, manager, list_entry_points):
        """A driver in use is included once, whether it is listed or not."""

        await manager.add({"driver": DRIVER})
        list_entry_points(managed=f"{__name__}:ManagedDriver")
        assert await manager.get_drivers() == [self.DRIVER_INFO]
        list_entry_points()
        assert await manager.get_drivers() == [self.DRIVER_INFO]

    async def test_no_entry_point_group(self, mock_persist_driver):
        """Without a group, only the drivers in use are known."""

        manager = DriverManager("test-driver")
        assert await manager.get_drivers() == []
        await manager.add({"driver": DRIVER})
        assert await manager.get_drivers() == [self.DRIVER_INFO]

    async def test_unnamed(self, manager, list_entry_points):
        """A subclass goes by its class name, not by the display name of its parent."""

        list_entry_points(unnamed=f"{__name__}:UnnamedDriver")
        driver = f"{__name__}.UnnamedDriver"
        info = {"driver": driver, "display_name": "UnnamedDriver", "description": None}
        assert await manager.get_drivers() == [self.DRIVER_INFO | info]

    @pytest.mark.parametrize("attr, error", [("NoSuchDriver", "NoSuchDriver"), ("OddDefaultDriver", "serializable")])
    async def test_broken(self, manager, list_entry_points, attr, error):
        """A driver that can't be described comes with its error, and the others are still there."""

        list_entry_points(broken=f"{__name__}:{attr}", managed=f"{__name__}:ManagedDriver")
        drivers = {d["display_name"]: d for d in await manager.get_drivers()}
        assert drivers["Managed Driver"] == self.DRIVER_INFO
        assert drivers[attr]["params"] is None
        assert error in drivers[attr]["error"]
