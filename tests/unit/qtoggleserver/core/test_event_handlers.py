import asyncio
import re

import pytest

from qtoggleserver import persist
from qtoggleserver.conf import settings
from qtoggleserver.core import events as core_events
from qtoggleserver.core.events import handlers as event_handlers
from qtoggleserver.lib.filter_event_handler import FilterEventHandler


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

    async def process_event(self, event: core_events.Event) -> None:
        self.calls.append("start")
        await self.release.wait()
        self.calls.append("end")

    async def cleanup(self) -> None:
        self.calls.append("cleanup")


class SteppedHandler(core_events.Handler):
    """Does something else for each event: sleeps for a number of seconds, or raises an exception."""

    def __init__(self, *steps: float | Exception) -> None:
        super().__init__()
        self.steps: list[float | Exception] = list(steps)
        self.handled: list[int] = []

    async def process_event(self, event: core_events.Event) -> None:
        no = event.no
        step = self.steps[no]
        if isinstance(step, Exception):
            raise step
        await asyncio.sleep(step)
        self.handled.append(no)


class FilterHandler(FilterEventHandler):
    pass


class DummyEvent(core_events.Event):
    TYPE = "dummy"

    def __init__(self, no: int = 0) -> None:
        super().__init__()
        self.no: int = no


def make_args(id_: str | None = "a", driver: str = DRIVER, **fields) -> dict:
    return {"id": id_, "driver": driver, "params": {}} | fields


async def trigger() -> None:
    """Trigger an event and let the handlers start working on it."""

    await core_events.trigger(DummyEvent())
    await asyncio.sleep(0)


@pytest.fixture
def manager(mock_persist_driver, monkeypatch) -> event_handlers.HandlerManager:
    manager = event_handlers.HandlerManager("event-handler")
    monkeypatch.setattr(event_handlers, "manager", manager)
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

    def test_log_display_name(self, caplog):
        """Should tell the display name in the log, also after a change, whatever characters it has."""

        handler = RecordingHandler.create(DRIVER, {"display_name": "Alarm"}, {}, "alarm")
        handler.error("failed to handle %s", "event")
        handler.set_display_name("100%d")
        handler.error("failed to handle %s", "event")
        handler.error("50% done")
        handler.set_display_name("")
        handler.error("50% done")

        assert [r.getMessage() for r in caplog.records] == [
            "Alarm: failed to handle event",
            "100%d: failed to handle event",
            "100%d: 50% done",
            "50% done",
        ]

    def test_str(self):
        handler = RecordingHandler.create(DRIVER, {"display_name": "Alarm"}, {}, "handler_1")

        assert str(handler) == "event handler Alarm (handler_1)"

    def test_to_persisted(self):
        handler = RecordingHandler.create(DRIVER, {"display_name": "Alarm", "enabled": False}, {"size": 2}, "alarm")

        assert handler.to_persisted() == {
            "driver": DRIVER,
            "params": {"size": 2},
            "display_name": "Alarm",
            "enabled": False,
        }


class TestQueue:
    @staticmethod
    async def handle(handler: core_events.Handler, count: int) -> None:
        core_events.register_handler(handler)
        for no in range(count):
            await core_events.trigger(DummyEvent(no))
        await handler.stop()

    async def test_order(self, manager):
        """Should handle events in the order in which they came, whatever time each of them takes."""

        handler = SteppedHandler(0.03, 0, 0.01, 0)

        await self.handle(handler, 4)

        assert handler.handled == [0, 1, 2, 3]

    async def test_error(self, manager, caplog):
        """Should log the error and go on with the next event."""

        handler = SteppedHandler(0, RuntimeError("oops"), TimeoutError("server is slow"), 0)

        await self.handle(handler, 4)

        assert handler.handled == [0, 3]
        errors = [r for r in caplog.records if r.levelname == "ERROR"]
        assert [r.getMessage() for r in errors] == ["failed to handle dummy event"] * 2
        assert all(r.name.endswith(handler.get_id()) and r.exc_info for r in errors)

    async def test_timeout(self, manager, monkeypatch, caplog):
        """Should give up on an event that takes too long and go on with the next one."""

        monkeypatch.setattr(SteppedHandler, "PROCESS_TIMEOUT", 0.01)
        handler = SteppedHandler(0, 10, 0)

        await self.handle(handler, 3)

        assert handler.handled == [0, 2]
        assert "gave up on dummy event" in caplog.text

    async def test_full(self, manager, monkeypatch, caplog):
        """Should drop the oldest events when too many wait, and tell about it once."""

        monkeypatch.setattr(SteppedHandler, "QUEUE_SIZE", 3)
        handler = SteppedHandler(*[0] * 10)

        await self.handle(handler, 10)

        assert handler.handled == [7, 8, 9]
        assert caplog.text.count("falling behind") == 1

    async def test_slow_handler_delays_no_one_else(self, manager):
        slow, fast = SteppedHandler(10, 10), SteppedHandler(0, 0)
        core_events.register_handler(slow)

        async with asyncio.timeout(1):
            await self.handle(fast, 2)

        assert (slow.handled, fast.handled) == ([], [0, 1])

    async def test_others_get_their_turn(self, manager, mocker):
        """Should let others run between events, even if handling them never waits for anything."""

        handler = RecordingHandler()
        mocker.patch.object(handler, "process_event")
        core_events.register_handler(handler)
        for no in range(3):
            await core_events.trigger(DummyEvent(no))

        await asyncio.sleep(0)

        assert handler.process_event.call_count == 1

    async def test_idle_handler_has_no_task(self, manager):
        """Should run a task only while there are events, also for those that come later."""

        handler = SteppedHandler(0, 0)
        core_events.register_handler(handler)
        for no in (0, 1):
            await core_events.trigger(DummyEvent(no))
            assert handler._worker_task
            await asyncio.sleep(0.01)
            assert handler.handled[-1] == no
            assert handler._worker_task is None


class TestImmediateHandler:
    async def test_done_before_trigger_returns(self, manager, caplog):
        """Should have handled the event once it is triggered, and not keep others from it when it fails."""

        class Immediate(core_events.ImmediateHandler):
            def __init__(self, fails: bool) -> None:
                super().__init__()
                self.fails: bool = fails
                self.handled: int = 0

            def process_event_now(self, event: core_events.Event) -> None:
                if self.fails:
                    raise RuntimeError("oops")
                self.handled += 1

        failing, working = Immediate(True), Immediate(False)
        core_events.register_handler(failing)
        core_events.register_handler(working)

        await core_events.trigger(DummyEvent())

        assert working.handled == 1
        assert "failed to handle dummy event" in caplog.text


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
        """Should give up on a handler that is stuck, together with the events that wait."""

        monkeypatch.setattr(RecordingHandler, "STOP_TIMEOUT", 0.01)
        handler = await manager.add(make_args())
        handler.release.clear()
        await trigger()
        await trigger()

        await manager.remove("a")
        handler.release.set()
        await asyncio.sleep(0.01)

        assert handler.calls == ["start", "cleanup"]
        assert "giving up on 2 events" in caplog.text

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
        """Should load saved handlers as they were, and dispatch no events to those that can't be created."""

        for record in (
            make_args("a", display_name="A"),
            make_args("bad", f"{__name__}.FilterHandler", params={"filter": {"port_value": 5}}),
            make_args("good", f"{__name__}.FilterHandler", params={"filter": {"port": {"value": 5}}}),
            make_args("off", enabled=False),
        ):
            await persist.insert("event_handlers", record)

        await event_handlers.manager.load()
        await trigger()

        assert {h.get_id(): h.is_enabled() for h in manager.get_all()} == {
            "a": True,
            "bad": True,
            "good": True,
            "off": False,
        }
        assert [h.get_id() for h in event_handlers._handlers] == ["a", "good", "off"]
        assert manager.get("a").get_display_name() == "A"
        assert manager.get("a").calls == ["start", "end"]
        assert manager.get("off").calls == ["cleanup"]

    async def test_unknown_param(self, manager, caplog):
        """Should load a handler with a param that its driver no longer takes, with a warning."""

        await persist.insert("event_handlers", make_args(params={"size": 2, "color": "red"}))

        await manager.load()

        assert manager.get("a").get_params() == {"size": 2, "color": "red"}
        assert "unexpected param color" in caplog.text


class TestConfigImport:
    @pytest.fixture
    def start(self, manager, mocker):
        """Start as if the server had just been restarted, with some handlers in the config file."""

        async def start(*config: dict) -> list[dict]:
            await manager.cleanup()
            mocker.patch.object(settings, "event_handlers", list(config))
            await manager.load()
            return [h.to_persisted() | {"id": h.get_id()} for h in manager.get_all()]

        return start

    async def test_saves_them(self, start):
        """Old filters are converted, and the name becomes the id if it can."""
        config = [
            {
                "driver": f"{__name__}.FilterHandler",
                "name": "alarm",
                "filter": {"type": "value-change", "port_id": "p1", "port_value_transition": ["any", True]},
            },
            {"driver": DRIVER, "name": "All Events", "params": {"size": 2}},
        ]
        params = {"filter": {"type": "value-change", "port": {"id": "p1", "value_transition": {"to": True}}}}

        for alarm, other in (await start(*config), await start()):  # they are still there without the config
            assert alarm == make_args("alarm", f"{__name__}.FilterHandler", params=params) | {
                "display_name": "",
                "enabled": True,
            }
            assert (other["display_name"], other["params"]) == ("All Events", {"size": 2})
            assert re.match("^handler_[0-9a-f]{8}$", other["id"])
        assert "port_id" in config[0]["filter"]  # the settings stay as they are

    async def test_only_once(self, manager, start):
        """Handlers that were removed must not come back."""
        config = [{"driver": DRIVER, "name": name} for name in ("a", "b")]
        await start(*config)
        await manager.remove("a")

        assert [args["id"] for args in await start(*config)] == ["b"]

    async def test_shared_name(self, start):
        """Names were only used in logs, so handlers could share one."""
        handlers = await start(*({"driver": DRIVER, "name": "a", "size": size} for size in (1, 2)))

        assert [(args["display_name"], args["params"]) for args in handlers] == [("a", {"size": 1}), ("a", {"size": 2})]

    async def test_bad_entries(self, start):
        """They must not stop the others. One whose driver is missing is kept, with its filter converted."""
        handlers = await start(
            {"name": "no_driver"},
            {"driver": DRIVER, "filter": {"port_value_transition": [1]}},
            {"driver": "no.such.Driver", "name": "a", "filter": {"port_id": "p1"}},
            {"driver": DRIVER, "name": "b"},
        )

        assert [args["id"] for args in handlers] == ["a", "b"]
        assert (await persist.get("event_handlers", "a"))["params"] == {"filter": {"port": {"id": "p1"}}}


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
