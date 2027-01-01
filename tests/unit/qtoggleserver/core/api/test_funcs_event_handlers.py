import asyncio

from types import SimpleNamespace

import pytest

from qtoggleserver import persist
from qtoggleserver.core import api as core_api
from qtoggleserver.core import events as core_events
from qtoggleserver.core.api.funcs import backup as backup_api_funcs
from qtoggleserver.core.api.funcs import event_handlers as event_handlers_api_funcs
from qtoggleserver.core.events import handlers as event_handlers


DRIVER = f"{__name__}.SomeHandler"
PARAMS = {"api_key": "secret", "size": 1}
HIDDEN = {"api_key": "set", "size": 1}
EVENT = {"type": "value-change", "params": {"id": "bid1", "value": True}}


class SomeHandler(core_events.Handler):
    DISPLAY_NAME = "Some Handler"
    PARAMS = {"api_key": {"sensitive": True}}

    def __init__(self, *, api_key: str = "", size: int | bool = 1, **kwargs) -> None:
        super().__init__(**kwargs)
        if size == 13:
            raise ValueError("bad luck")

    async def process_event(self, event: core_events.Event) -> None:
        pass


class TestableHandler(SomeHandler):
    __test__ = False
    failure: Exception | None = None

    def supports_fake_events(self) -> bool:
        return True

    async def process_fake_event(self, event: core_events.Event) -> None:
        if self.failure:
            raise self.failure
        self.tested = event


class EventRecorder(core_events.ImmediateHandler):
    def __init__(self) -> None:
        super().__init__()
        self.events: list[tuple[str, dict]] = []

    def process_event_now(self, event: core_events.Event) -> None:
        self.events.append((event.get_type(), event.get_params()))


def make_json(id_: str = "a", **fields) -> dict:
    return {
        "id": id_,
        "driver": DRIVER,
        "driver_display_name": "Some Handler",
        "display_name": "",
        "enabled": True,
        "testable": False,
        "profile_id": None,
        "params": HIDDEN,
        "error": None,
    } | fields


@pytest.fixture(autouse=True)
async def recorder(mock_persist_driver, monkeypatch) -> EventRecorder:
    recorder = EventRecorder()
    monkeypatch.setattr(event_handlers, "_handlers", [recorder])
    monkeypatch.setattr(event_handlers.manager, "lock", asyncio.Lock())  # each test has its own event loop
    yield recorder
    for handler in list(event_handlers.get_all()):
        await event_handlers.remove(handler.get_id())


@pytest.fixture
async def handler() -> core_events.Handler:
    return await event_handlers.add({"id": "a", "driver": DRIVER, "params": PARAMS})


@pytest.fixture
def call(mock_api_request_maker):
    async def call(method: str, *args, level: int = core_api.ACCESS_LEVEL_ADMIN, **kwargs):
        name = {
            "GET": "get_event_handlers",
            "POST": "post_event_handlers",
            "PUT": "put_event_handlers",
            "PATCH": "patch_event_handler",
            "DELETE": "delete_event_handler",
            "TEST": "post_event_handler_test",
        }[method]
        method = "POST" if method == "TEST" else method
        request = mock_api_request_maker(method, "/api/event-handlers", access_level=level, **kwargs)
        return await getattr(event_handlers_api_funcs, name)(request, *args)

    return call


class TestGet:
    async def test_ok(self, call, handler):
        assert await call("GET") == [make_json()]

    async def test_secrets(self, call, handler):
        """Should show the secrets to backups."""

        assert await call("GET", query={"secrets": "true"}) == [make_json(params=PARAMS)]

    async def test_drivers(self, mock_api_request_maker, handler):
        request = mock_api_request_maker("GET", "/", access_level=core_api.ACCESS_LEVEL_ADMIN)
        drivers = await event_handlers_api_funcs.get_event_handler_drivers(request)

        driver = next(d for d in drivers if d["driver"] == DRIVER)
        assert driver["display_name"] == "Some Handler"
        assert driver["params"]["properties"]["api_key"]["sensitive"] is True


class TestPost:
    async def test_ok(self, call, recorder):
        params = {"id": "a", "driver": DRIVER, "display_name": "A", "enabled": False, "params": PARAMS}

        result = await call("POST", params)

        assert result == make_json(display_name="A", enabled=False)
        assert await persist.get("event_handlers", "a") == params
        assert recorder.events == [("event-handler-add", result)]

    async def test_defaults(self, call):
        result = await call("POST", {"driver": DRIVER})

        assert result["id"].startswith("handler_")
        assert result == make_json(result["id"], params={})

    async def test_copy(self, call, handler):
        """Should take the hidden secrets of a copy from the original, and drop them when that isn't known."""

        await call("POST", make_json("b") | {"copy_of": "a"})
        await call("POST", make_json("c", params={"api_key": "other"}) | {"copy_of": "a"})
        await call("POST", make_json("d"))

        assert event_handlers.get("b").get_params() == PARAMS
        assert event_handlers.get("c").get_params() == {"api_key": "other"}
        assert event_handlers.get("d").get_params() == {"size": 1}

    @pytest.mark.parametrize(
        "params, status, code, error_params",
        [
            ({}, 400, "missing-field", {"field": "driver"}),
            ({"driver": "no.such.Driver"}, 404, "no-such-driver", {}),
            ({"driver": DRIVER, "id": "a"}, 400, "duplicate-event-handler", {}),
            ({"driver": DRIVER, "copy_of": "gone"}, 404, "no-such-event-handler", {}),
            ({"driver": DRIVER, "id": "a b"}, 400, "invalid-field", {"field": "id"}),
            ({"driver": DRIVER, "id": "drivers"}, 400, "invalid-field", {"field": "id"}),
            ({"driver": DRIVER, "size": 1}, 400, "invalid-request", {"field": "size"}),
            ({"driver": DRIVER, "params": {"size": "1"}}, 400, "invalid-field", {"field": "params.size"}),
            ({"driver": DRIVER, "params": {"seize": 1}}, 400, "invalid-field", {"field": "params.seize"}),
            ({"driver": DRIVER, "params": {"enabled": True}}, 400, "invalid-field", {"field": "params.enabled"}),
            ({"driver": DRIVER, "params": {"size": 13}}, 400, "invalid-request", {"details": "bad luck"}),
        ],
    )
    async def test_refused(self, call, handler, recorder, params, status, code, error_params):
        with pytest.raises(core_api.APIError, match=code) as e:
            await call("POST", params)

        assert (e.value.status, e.value.params) == (status, error_params)
        assert list(event_handlers.get_all()) == [handler]
        assert recorder.events == []


class TestPatch:
    async def test_turn_off(self, call, handler, recorder):
        """Should keep all else, including the secrets."""

        result = await call("PATCH", "a", {"enabled": False})

        assert result == make_json(enabled=False)
        assert event_handlers.get("a").get_params() == PARAMS
        assert not handler.is_enabled()
        assert (await persist.get("event_handlers", "a"))["enabled"] is False
        assert recorder.events == [("event-handler-update", result)]

    async def test_display_name(self, call, handler, recorder):
        """Should not restart the handler when only its display name changes, even if all else is sent back."""

        result = await call("PATCH", "a", make_json(display_name="A"))

        assert result == make_json(display_name="A")
        assert event_handlers.get("a") is handler
        assert (await persist.get("event_handlers", "a"))["display_name"] == "A"
        assert recorder.events == [("event-handler-update", result)]

    async def test_params(self, call, handler):
        await call("PATCH", "a", {"params": HIDDEN | {"size": 2}})

        assert event_handlers.get("a") is not handler
        assert event_handlers.get("a").get_params() == {"api_key": "secret", "size": 2}

    async def test_param_of_another_type(self, call, handler):
        """Should notice that `true` replaces 1, although Python takes them as equal."""

        await call("PATCH", "a", {"params": HIDDEN | {"size": True}})

        assert event_handlers.get("a").get_params()["size"] is True

    async def test_wrong_saved_params(self, call):
        """Should let other fields change when the saved params are wrong, such as after an upgrade of the driver."""

        await event_handlers.add({"id": "b", "driver": DRIVER, "params": {"old": 1}})

        assert (await call("PATCH", "b", {"enabled": False, "params": {"old": 1}}))["enabled"] is False

    @pytest.mark.parametrize(
        "params, status, code, error_params",
        [
            ({"id": "b"}, 400, "invalid-field", {"field": "id"}),
            ({"driver": "no.such.Driver"}, 404, "no-such-driver", {}),
            ({"params": {"size": "1"}, "display_name": "A"}, 400, "invalid-field", {"field": "params.size"}),
        ],
    )
    async def test_refused(self, call, handler, recorder, params, status, code, error_params):
        """Should not even stop the handler."""

        with pytest.raises(core_api.APIError, match=code) as e:
            await call("PATCH", "a", params)

        assert (e.value.status, e.value.params) == (status, error_params)
        assert event_handlers.get("a") is handler
        assert handler.is_enabled()
        assert handler.get_display_name() == ""
        assert recorder.events == []

    async def test_failure_puts_old_one_back(self, call, handler):
        with pytest.raises(core_api.APIError, match="invalid-request"):
            await call("PATCH", "a", {"params": {"size": 13}})

        assert event_handlers.get("a").get_params() == PARAMS
        assert event_handlers.get("a").is_enabled()

    async def test_no_such_handler(self, call):
        with pytest.raises(core_api.APIError, match="no-such-event-handler") as e:
            await call("PATCH", "b", {"enabled": False})

        assert e.value.status == 404

    async def test_at_the_same_time(self, call, handler, mocker):
        """Should make one change after the other, since stopping a handler may take a while."""

        async def cleanup() -> None:
            await asyncio.sleep(0.01)

        mocker.patch.object(SomeHandler, "cleanup", side_effect=cleanup)

        await asyncio.gather(
            call("PATCH", "a", {"enabled": False}),
            call("PATCH", "a", {"params": HIDDEN | {"size": 2}}),
            call("PATCH", "a", {"display_name": "A"}),
        )

        assert await call("GET") == [make_json(display_name="A", enabled=False, params=HIDDEN | {"size": 2})]
        assert len(event_handlers._handlers) == 2  # with the recorder


class TestDelete:
    async def test_ok(self, call, handler, recorder):
        await call("DELETE", "a")

        assert await call("GET") == []
        assert await persist.query("event_handlers") == []
        assert recorder.events == [("event-handler-remove", {"id": "a"})]

    async def test_twice(self, call, handler, mocker):
        async def cleanup() -> None:
            await asyncio.sleep(0.01)

        mocker.patch.object(SomeHandler, "cleanup", side_effect=cleanup)
        results = await asyncio.gather(call("DELETE", "a"), call("DELETE", "a"), return_exceptions=True)

        assert results[0] is None
        assert results[1].code == "no-such-event-handler"


class TestPut:
    async def test_restore(self, call, handler, recorder):
        """Should replace all handlers with those of the backup, and keep the ones that can't be created."""

        backup = [
            make_json("b", params=PARAMS, enabled=False),
            make_json("c", params={"size": 13}),
            make_json("d", from_a_newer_version=1),
        ]

        await call("PUT", backup)

        assert await call("GET") == [
            make_json("b", enabled=False),
            make_json("c", params={"size": 13}, error="bad luck"),
            make_json("d", params={"size": 1}),
        ]
        assert event_handlers.get("b").get_params() == PARAMS
        assert [(t, p["id"]) for t, p in recorder.events] == [
            ("event-handler-remove", "a"),
            ("event-handler-add", "b"),
            ("event-handler-add", "c"),
            ("event-handler-add", "d"),
        ]

    async def test_missing_driver(self, call):
        """Should save the handler, so that it works once its driver is installed, but not dispatch events to it."""

        await call("PUT", [make_json("a", driver="does.not.Exist", params=PARAMS)])

        (handler,) = await call("GET")
        assert handler["params"] == {"api_key": "set", "size": None}
        assert "does.not.Exist" in handler["error"]
        assert len(event_handlers._handlers) == 1  # the recorder
        assert (await persist.query("event_handlers"))[0]["params"] == PARAMS

        await call("DELETE", "a")
        assert await persist.query("event_handlers") == []

    async def test_stops_at_the_same_time(self, call, handler, mocker):
        """Should not wait for the old handlers one after the other."""

        await event_handlers.add({"id": "b", "driver": DRIVER, "params": {}})
        stopping = asyncio.Barrier(2)
        mocker.patch.object(SomeHandler, "cleanup", side_effect=stopping.wait)

        async with asyncio.timeout(1):
            await call("PUT", [])

        assert await call("GET") == []

    async def test_hidden_secrets(self, call, handler):
        """A backup with hidden secrets keeps the ones that the device still has."""

        await call("PUT", await call("GET"))

        assert event_handlers.get("a").get_params() == PARAMS


class TestProfileChange:
    async def test_ok(self, call, recorder):
        """Should tell about the handlers that change, as if they were changed one by one."""

        manager = event_handlers.manager
        await manager.add_profile({"id": "p", "driver": DRIVER, "params": {"api_key": "old"}})
        for id_, params in (("a", {}), ("b", {"api_key": "own"})):
            await event_handlers.add({"id": id_, "driver": DRIVER, "profile_id": "p", "params": params})

        await manager.update_profile("p", {"params": {"api_key": "new"}})

        assert [(t, p["id"]) for t, p in recorder.events] == [("event-handler-update", "a")]
        await call("DELETE", "a")
        await call("DELETE", "b")
        await manager.remove_profile("p")


class TestPermissions:
    @pytest.mark.parametrize("level", [core_api.ACCESS_LEVEL_NORMAL, core_api.ACCESS_LEVEL_VIEWONLY])
    @pytest.mark.parametrize(
        "method, args",
        [("GET", ()), ("POST", ({},)), ("PUT", ([],)), ("PATCH", ("a", {})), ("DELETE", ("a",))],
    )
    async def test_only_admins(self, call, handler, method, args, level):
        with pytest.raises(core_api.APIError, match="forbidden"):
            await call(method, *args, level=level)

    def test_events(self):
        for event_class in (core_events.HandlerAdd, core_events.HandlerUpdate, core_events.HandlerRemove):
            assert event_class.REQUIRED_ACCESS == core_api.ACCESS_LEVEL_ADMIN


class TestBackup:
    async def test_restored_last(self, mock_api_request_maker):
        request = mock_api_request_maker("GET", "/", access_level=core_api.ACCESS_LEVEL_ADMIN)
        endpoints = await backup_api_funcs.get_backup_endpoints(request)

        assert max(endpoints, key=lambda e: e["order"])["path"] == "/event-handlers"


class TestTest:
    @pytest.fixture
    async def handler(self) -> core_events.Handler:
        return await event_handlers.add({"id": "a", "driver": f"{__name__}.TestableHandler", "params": {}})

    async def test_value_change(self, call, handler, recorder, mock_bool_port1):
        """Should give the event only to the tested handler, exactly as sent, and leave the port alone."""

        params = {"id": "bid1", "value": True, "old_value": None}
        recorder.events.clear()
        await call("TEST", "a", {"type": "value-change", "params": params})

        event = handler.tested
        assert isinstance(event, core_events.ValueChange)
        assert (event.get_port().get_id(), event.old_value, event.new_value) == ("bid1", None, True)
        assert event.get_params() == params
        assert recorder.events == []
        assert mock_bool_port1.get_last_value() is None

    async def test_other_types(self, call, handler, mock_num_port1, mocker):
        """Should make up events about anything, with params that may differ from the actual ones."""

        slave, peripheral = SimpleNamespace(key="hub"), SimpleNamespace(key="inverter")
        mocker.patch("qtoggleserver.slaves.devices._slaves_by_name", {"hub": slave})
        mocker.patch("qtoggleserver.peripherals.get", side_effect={"inverter": peripheral}.get)

        for type_, params, get_subject, subject in (
            ("port-update", {"id": "nid1", "online": False}, lambda e: e.get_port().get_id(), "nid1"),
            ("port-remove", {"id": "nid1", "permanent": True}, lambda e: e.is_permanent(), True),
            ("port-rename", {"id": "nid1", "new_id": "new"}, lambda e: (e.get_id(), e.get_new_id()), ("nid1", "new")),
            ("slave-device-update", {"name": "hub", "online": False}, lambda e: e.get_slave().key, "hub"),
            (
                "peripheral-update",
                {"id": "inverter", "name": None, "online": False},
                lambda e: e.get_peripheral().key,
                "inverter",
            ),
            ("device-update", {"name": "other"}, type, core_events.DeviceUpdate),
            ("full-update", {}, type, core_events.FullUpdate),
        ):
            await call("TEST", "a", {"type": type_, "params": params})

            event = handler.tested
            assert (event.get_type(), event.get_params()) == (type_, params)
            assert get_subject(event) == subject

    @pytest.mark.parametrize(
        "error, message", [(ValueError("wrong token"), "wrong token"), (TimeoutError(), "TimeoutError")]
    )
    async def test_error(self, call, handler, mock_bool_port1, error, message):
        handler.failure = error

        with pytest.raises(core_api.APIError) as exc_info:
            await call("TEST", "a", EVENT)

        assert (exc_info.value.status, exc_info.value.code) == (502, "event-handler-error")
        assert exc_info.value.params == {"message": message}

    @pytest.mark.parametrize(
        "params, field",
        [
            ({"type": "nope", "params": {}}, "type"),
            ({"type": "event-handler-update", "params": {"id": "a"}}, "type"),
            ({"type": "value-change", "params": {"id": "missing", "value": True}}, "params.id"),
            ({"type": "value-change", "params": {"id": "bid1", "value": 1}}, "params.value"),
            ({"type": "value-change", "params": {"id": "nid1", "value": True}}, "params.value"),
            ({"type": "value-change", "params": {"id": "nid1", "value": 1, "old_value": "a"}}, "params.old_value"),
            ({"type": "port-update", "params": {"id": ["bid1"]}}, "params"),
            ({"type": "port-update", "params": {}}, "params.id"),
            ({"type": "port-update", "params": {"id": "nid1", "value": "abc"}}, "params.value"),
            ({"type": "port-rename", "params": {"id": "missing", "new_id": "new"}}, "params.id"),
            ({"type": "port-rename", "params": {"id": "nid1"}}, "params.new_id"),
            ({"type": "slave-device-update", "params": {"name": "missing"}}, "params.name"),
            ({"type": "slave-device-update", "params": {"name": "hub", "attrs": 1}}, "params"),
            ({"type": "peripheral-remove", "params": {"id": "missing"}}, "params.id"),
        ],
    )
    async def test_invalid(self, call, handler, mock_bool_port1, mock_num_port1, params, field):
        with pytest.raises(core_api.APIError) as exc_info:
            await call("TEST", "a", params)

        assert (exc_info.value.status, exc_info.value.code) == (400, "invalid-field")
        assert exc_info.value.params == {"field": field}

    async def test_not_testable(self, call, mock_bool_port1):
        await event_handlers.add({"id": "b", "driver": DRIVER, "params": PARAMS})
        await event_handlers.add({"id": "c", "driver": f"{__name__}.TestableHandler", "enabled": False, "params": {}})

        for id_, status, code in (
            ("b", 400, "event-handler-not-testable"),
            ("c", 400, "event-handler-disabled"),
            ("d", 404, "no-such-event-handler"),
        ):
            with pytest.raises(core_api.APIError) as exc_info:
                await call("TEST", id_, EVENT)
            assert (exc_info.value.status, exc_info.value.code) == (status, code)

    async def test_forbidden(self, call, handler):
        with pytest.raises(core_api.APIError) as exc_info:
            await call("TEST", "a", EVENT, level=core_api.ACCESS_LEVEL_NORMAL)

        assert exc_info.value.status == 403
