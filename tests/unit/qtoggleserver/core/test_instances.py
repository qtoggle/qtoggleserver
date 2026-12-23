import pytest

from qtoggleserver import persist
from qtoggleserver.core.instances import DriverLoadError, DuplicateInstance, InstanceManager
from qtoggleserver.utils.driver import DriverMixin


DRIVER = f"{__name__}.Driver"


class Driver(DriverMixin):
    ID_PREFIX = "test"

    def __init__(self, *, size: int = 1) -> None:
        super().__init__()
        if size < 0:
            raise ValueError("negative size")


class Manager(InstanceManager[Driver]):
    def __init__(self) -> None:
        super().__init__("test_instances")
        self.calls: list[tuple[str, str]] = []

    async def init_instance(self, instance: Driver) -> None:
        self.calls.append(("init", instance.get_id()))

    async def cleanup_instance(self, instance: Driver) -> None:
        self.calls.append(("cleanup", instance.get_id()))


def make_args(id_: str | None = "a", **params) -> dict:
    return {"id": id_, "driver": DRIVER, "params": params}


@pytest.fixture
def manager(mock_persist_driver) -> Manager:
    return Manager()


async def get_saved() -> dict:
    return {r.pop("id"): r["params"] for r in await persist.query("test_instances")}


class TestAdd:
    async def test_ok(self, manager):
        instance = await manager.add(make_args(size=2))

        assert manager.get("a") is instance
        assert list(manager.get_all()) == [instance]
        assert manager.calls == [("init", "a")]
        assert await persist.get("test_instances", "a") == make_args(size=2)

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

        with pytest.raises(DuplicateInstance):
            await manager.add(make_args(size=2))

        assert manager.get("a") is instance
        assert manager.calls == [("init", "a")]
        assert await get_saved() == {"a": {"size": 1}}

    async def test_no_such_driver(self, manager):
        with pytest.raises(DriverLoadError):
            await manager.add({"driver": "does.not.exist"})


class TestRemove:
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


class TestReplace:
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
            (make_args("b"), DuplicateInstance),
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


class TestLoad:
    async def test_ok(self, manager):
        """A bad entry is skipped, and stays saved."""
        for args in (make_args("bad", size=-1), make_args("a", size=2)):
            await persist.replace("test_instances", args["id"], args)

        await manager.load()

        assert {i.get_id(): i.get_params() for i in manager.get_all()} == {"a": {"size": 2}}
        assert await get_saved() == {"bad": {"size": -1}, "a": {"size": 2}}


class TestCleanup:
    async def test_ok(self, manager):
        await manager.add(make_args("a"))
        await manager.add(make_args("b"))
        await manager.cleanup()

        assert not manager.get_all()
        assert set(await get_saved()) == {"a", "b"}

    async def test_nothing_to_clean_up(self, manager):
        await manager.cleanup()
