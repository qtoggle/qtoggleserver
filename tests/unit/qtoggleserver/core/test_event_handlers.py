import asyncio

import pytest

from qtoggleserver import persist
from qtoggleserver.core import events as core_events
from qtoggleserver.core.events import handlers as event_handlers
from qtoggleserver.lib.filter_event_handler import FilterEventHandler
from qtoggleserver.utils.drivers import DuplicateDriverID


DRIVER = f"{__name__}.RecordingHandler"


class RecordingHandler(core_events.Handler):
    created: list[RecordingHandler] = []

    def __init__(self, *, size: int = 1, **kwargs) -> None:
        super().__init__(**kwargs)
        if size < 0:
            raise ValueError("negative size")
        self.calls: list[str] = []
        self.release: asyncio.Event = asyncio.Event()
        self.release.set()
        self.created.append(self)

    async def handle_event(self, event: core_events.Event) -> None:
        self.calls.append("start")
        await self.release.wait()
        self.calls.append("end")

    async def cleanup(self) -> None:
        self.calls.append("cleanup")


class InlineHandler(RecordingHandler):
    FIRE_AND_FORGET = False


class FilterHandler(FilterEventHandler):
    pass


class DummyEvent(core_events.Event):
    TYPE = "dummy"


def make_args(id_: str | None = "a", driver: str = DRIVER, **fields) -> dict:
    return {"id": id_, "driver": driver, "params": {}} | fields


async def trigger() -> None:
    """Trigger an event and let the handlers start working on it."""

    await core_events.trigger(DummyEvent())
    await asyncio.sleep(0)


@pytest.fixture
def manager(mock_persist_driver, monkeypatch) -> event_handlers.HandlerManager:
    manager = event_handlers.HandlerManager("event_handlers")
    monkeypatch.setattr(event_handlers, "_manager", manager)
    monkeypatch.setattr(event_handlers, "_handlers", [])
    monkeypatch.setattr(RecordingHandler, "created", [])
    return manager


class TestHandler:
    def test_id(self):
        """Should use the id in the log, and give a random one when there is none."""

        given = RecordingHandler.create(DRIVER, {}, {}, "alarm")
        random = RecordingHandler()

        assert str(given) == "event handler alarm"
        assert given._logger.name.endswith(".alarm")
        assert random.get_id().startswith("handler_")
        assert random.get_id() != RecordingHandler().get_id()

    def test_to_persisted(self):
        handler = RecordingHandler.create(DRIVER, {"display_name": "Alarm", "enabled": False}, {"size": 2}, "alarm")

        assert handler.to_persisted() == {
            "driver": DRIVER,
            "params": {"size": 2},
            "display_name": "Alarm",
            "enabled": False,
        }


class TestAdd:
    async def test_enabled(self, manager):
        """Should save a new handler and give it events."""

        handler = await manager.add(make_args(display_name="Alarm"))
        await trigger()

        assert handler.calls == ["start", "end"]
        assert await persist.get("event_handlers", "a") == make_args(display_name="Alarm", enabled=True)

    async def test_disabled(self, manager):
        """Should save a handler that is off, but give it no events and stop what its constructor has started."""

        handler = await manager.add(make_args(enabled=False))
        await trigger()

        assert manager.get("a") is handler
        assert handler.calls == ["cleanup"]
        assert (await persist.get("event_handlers", "a"))["enabled"] is False

    async def test_duplicate(self, manager):
        """Should refuse an id that is in use, before creating a handler that nothing would clean up."""

        handler = await manager.add(make_args())

        with pytest.raises(DuplicateDriverID):
            await manager.add(make_args())

        assert RecordingHandler.created == [handler]


class TestRemove:
    async def test_finishes_events_first(self, manager):
        """Should give a removed handler no more events, and clean it up after it finishes with its current one."""

        handler = await manager.add(make_args())
        handler.release.clear()
        await trigger()

        task = asyncio.create_task(manager.remove("a"))
        await asyncio.sleep(0)
        await trigger()
        assert handler.calls == ["start"]
        assert not task.done()

        handler.release.set()
        await task
        assert handler.calls == ["start", "end", "cleanup"]
        assert await persist.query("event_handlers") == []

    async def test_event_takes_too_long(self, manager, monkeypatch, caplog):
        """Should stop waiting for a handler that is stuck."""

        monkeypatch.setattr(RecordingHandler, "STOP_TIMEOUT", 0.01)
        handler = await manager.add(make_args())
        handler.release.clear()
        await trigger()

        await manager.remove("a")

        assert handler.calls == ["start", "cleanup"]
        assert "still working on 1 events" in caplog.text
        handler.release.set()

    async def test_disabled(self, manager):
        """Should not clean up a handler twice."""

        handler = await manager.add(make_args(enabled=False))
        await manager.remove("a")

        assert handler.calls == ["cleanup"]

    async def test_cleanup_error(self, manager, mocker, caplog):
        """Should remove a handler even if it fails to clean up."""

        handler = await manager.add(make_args())
        mocker.patch.object(handler, "cleanup", side_effect=RuntimeError("no way"))

        await manager.remove("a")

        assert manager.get("a") is None
        assert "failed to clean up" in caplog.text
        assert event_handlers._handlers == []

    async def test_while_another_one_handles_the_event(self, manager):
        """Should not give an event to a handler that has been removed after the event was triggered."""

        first = await manager.add(make_args("first", f"{__name__}.InlineHandler"))
        second = await manager.add(make_args("second"))
        first.release.clear()
        task = asyncio.create_task(trigger())
        await asyncio.sleep(0)

        await manager.remove("second")
        first.release.set()
        await task

        assert first.calls == ["start", "end"]
        assert second.calls == ["cleanup"]

    async def test_others_still_get_the_event(self, manager):
        """Should give an event to all other handlers when one is removed while the event is being handled."""

        first = await manager.add(make_args("first", f"{__name__}.InlineHandler"))
        await manager.add(make_args("second", f"{__name__}.InlineHandler"))
        third = await manager.add(make_args("third"))
        first.release.clear()
        task = asyncio.create_task(trigger())
        await asyncio.sleep(0)

        await manager.remove("first")
        first.release.set()
        await task

        assert manager.get("second").calls == third.calls == ["start", "end"]


class TestReplace:
    async def test_turn_off_and_on(self, manager):
        first = await manager.add(make_args())
        off = await manager.replace("a", make_args(enabled=False))
        on = await manager.replace("a", make_args(enabled=True))
        await trigger()

        assert [first.calls, off.calls, on.calls] == [["cleanup"], ["cleanup"], ["start", "end"]]

    async def test_failure_keeps_handling(self, manager):
        """Should put the old handler back, so that it still gets events."""

        await manager.add(make_args())

        with pytest.raises(ValueError):
            await manager.replace("a", make_args(params={"size": -1}))
        await trigger()

        assert RecordingHandler.created[-1] is manager.get("a")
        assert manager.get("a").calls == ["start", "end"]


class TestLoad:
    async def test_ok(self, manager):
        """Should load saved handlers as they were, except for those that can't be created."""

        for record in (
            make_args("a", display_name="A"),
            make_args("bad", f"{__name__}.FilterHandler", params={"filter": {"port_value": 5}}),
            make_args("good", f"{__name__}.FilterHandler", params={"filter": {"port": {"value": 5}}}),
            make_args("off", enabled=False),
        ):
            await persist.insert("event_handlers", record)

        await event_handlers._manager.load()
        await trigger()

        assert {h.get_id(): h.is_enabled() for h in manager.get_all()} == {"a": True, "good": True, "off": False}
        assert manager.get("a").get_display_name() == "A"
        assert manager.get("a").calls == ["start", "end"]
        assert manager.get("off").calls == ["cleanup"]

    async def test_unknown_param(self, manager, caplog):
        """Should load a handler with a param that its driver no longer takes, with a warning."""

        await persist.insert("event_handlers", make_args(params={"size": 2, "color": "red"}))

        await manager.load()

        assert manager.get("a").get_params() == {"size": 2, "color": "red"}
        assert "unexpected param color" in caplog.text


class TestCleanup:
    async def test_all_handlers(self, manager):
        """Should stop the saved handlers and the server's own ones, and keep the saved ones."""

        added = await manager.add(make_args())
        own = RecordingHandler()
        core_events.register_handler(own)
        own.release.clear()
        await trigger()
        own.release.set()

        await event_handlers.cleanup()

        assert added.calls == own.calls == ["start", "end", "cleanup"]
        assert event_handlers._handlers == []
        assert len(await persist.query("event_handlers")) == 1
