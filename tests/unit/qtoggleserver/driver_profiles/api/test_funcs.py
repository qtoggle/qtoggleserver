import asyncio

import pytest

from qtoggleserver import peripherals, persist
from qtoggleserver.core import api as core_api
from qtoggleserver.core import events as core_events
from qtoggleserver.core.api.funcs import backup as backup_api_funcs
from qtoggleserver.core.api.funcs import event_handlers as event_handlers_api_funcs
from qtoggleserver.core.events import handlers as event_handlers
from qtoggleserver.driver_profiles.api import funcs as driver_profiles_api_funcs
from tests.unit.qtoggleserver.core.api.test_funcs_event_handlers import DRIVER, HIDDEN, PARAMS, EventRecorder


OTHER_DRIVER = f"{__name__}.OtherHandler"


class OtherHandler(core_events.Handler):
    async def process_event(self, event: core_events.Event) -> None:
        pass


def make_json(id_: str = "p", **fields) -> dict:
    return {
        "id": id_,
        "driver": DRIVER,
        "driver_display_name": "Some Handler",
        "display_name": "",
        "params": HIDDEN,
        "error": None,
    } | fields


@pytest.fixture(autouse=True)
async def recorder(mock_persist_driver, monkeypatch) -> EventRecorder:
    recorder = EventRecorder()
    monkeypatch.setattr(event_handlers, "_handlers", [recorder])
    for manager in (event_handlers.manager, peripherals.manager):
        monkeypatch.setattr(manager, "lock", asyncio.Lock())  # each test has its own event loop
        monkeypatch.setattr(manager, "_profiles", {})
    yield recorder
    for handler in list(event_handlers.get_all()):
        await event_handlers.remove(handler.get_id())


@pytest.fixture
def call(mock_api_request_maker):
    async def call(func: str, *args, level: int = core_api.ACCESS_LEVEL_ADMIN, **kwargs):
        request = mock_api_request_maker("GET", "/", access_level=level, **kwargs)
        return await getattr(driver_profiles_api_funcs, func)(request, event_handlers.manager, *args)

    return call


@pytest.fixture
async def profile(call, recorder) -> dict:
    profile = await call("post_driver_profiles", {"id": "p", "driver": DRIVER, "params": PARAMS})
    recorder.events.clear()
    return profile


async def add_handler(id_: str = "a", profile: str | None = "p", **params) -> core_events.Handler:
    return await event_handlers.add({"id": id_, "driver": DRIVER, "profile_id": profile, "params": params})


def get_stored() -> dict:
    return event_handlers.manager.get_profile("p").get_params()


class TestPost:
    async def test_ok(self, call, recorder):
        result = await call(
            "post_driver_profiles", {"id": "p", "driver": DRIVER, "display_name": "P", "params": PARAMS}
        )

        assert result == make_json(display_name="P")
        assert await call("get_driver_profiles") == [result]
        assert await call("get_driver_profiles", query={"secrets": "true"}) == [
            make_json(display_name="P", params=PARAMS)
        ]
        assert recorder.events == [("event-handler-profile-add", result)]
        assert await persist.get("event_handler_profiles", "p")
        assert not peripherals.manager.get_all_profiles()

    async def test_peripheral_profile(self, mock_api_request_maker, recorder):
        driver = "tests.unit.qtoggleserver.mock.peripherals.MockPeripheral"
        request = mock_api_request_maker("POST", "/", access_level=core_api.ACCESS_LEVEL_ADMIN)
        await driver_profiles_api_funcs.post_driver_profiles(request, peripherals.manager, {"driver": driver})

        assert recorder.events[0][0] == "peripheral-profile-add"

    async def test_copy(self, call, profile):
        """Should take the secrets from the original."""

        await call("post_driver_profiles", {"id": "q", "driver": DRIVER, "params": HIDDEN, "copy_of": "p"})

        assert event_handlers.manager.get_profile("q").get_params() == PARAMS

    async def test_copy_of_instance(self, call):
        """Should take the secrets from an event handler."""

        await add_handler(profile=None, **PARAMS)
        await call("post_driver_profiles", {"id": "p", "driver": DRIVER, "params": HIDDEN, "copy_of_instance": "a"})

        assert get_stored() == PARAMS

    async def test_driver_is_listed(self, call):
        """Should describe a driver that only a profile uses, for its form."""

        await call("post_driver_profiles", {"driver": OTHER_DRIVER})

        assert OTHER_DRIVER in [d["driver"] for d in await event_handlers.get_drivers()]

    @pytest.mark.parametrize(
        "params, error",
        [
            ({"id": "p"}, (400, "duplicate-profile", {})),
            ({"params": {"size": "big"}}, (400, "invalid-field", {"field": "params.size"})),
            ({"params": {"color": 1}}, (400, "invalid-field", {"field": "params.color"})),
            ({"driver": "does.not.Exist"}, (404, "no-such-driver", {})),
            ({"copy_of": "gone"}, (404, "no-such-profile", {})),
            ({"copy_of_instance": "gone"}, (400, "invalid-field", {"field": "copy_of_instance"})),
            ({"enabled": True}, (400, "invalid-request", {"field": "enabled"})),
        ],
    )
    async def test_errors(self, call, profile, params, error):
        with pytest.raises(core_api.APIError) as e:
            await call("post_driver_profiles", {"driver": DRIVER} | params)

        assert (e.value.status, e.value.code, e.value.params) == error


class TestPatch:
    async def test_ok(self, call, profile, recorder):
        """Should keep the secrets that come back hidden, and tell about the handlers before the profile."""

        await add_handler()
        result = await call("patch_driver_profile", "p", profile | {"params": {"api_key": "set", "size": 2}})

        assert result == make_json(params={"api_key": "set", "size": 2})
        assert get_stored() == {"api_key": "secret", "size": 2}
        assert [t for t, _ in recorder.events] == ["event-handler-update", "event-handler-profile-update"]

    @pytest.mark.parametrize(
        "params, field",
        [
            ({"id": "q"}, "id"),
            ({"driver": OTHER_DRIVER}, "driver"),
            ({"params": {"size": "big"}}, "params.size"),
        ],
    )
    async def test_invalid_field(self, call, profile, params, field):
        with pytest.raises(core_api.APIError) as e:
            await call("patch_driver_profile", "p", params)

        assert (e.value.code, e.value.params) == ("invalid-field", {"field": field})
        assert get_stored() == PARAMS

    async def test_secret_that_was_never_there(self, call, profile):
        """Should leave it out, rather than save the word that hides it."""

        await call("patch_driver_profile", "p", {"params": {}})
        await call("patch_driver_profile", "p", {"params": {"api_key": "set"}})

        assert get_stored() == {}

    async def test_unknown(self, call):
        for func, args in (("patch_driver_profile", ({},)), ("delete_driver_profile", ())):
            with pytest.raises(core_api.APIError) as e:
                await call(func, "gone", *args)
            assert (e.value.status, e.value.code) == (404, "no-such-profile")


class TestMatchingInstances:
    async def test_ok(self, call, profile, recorder):
        for id_ in ("a", "b"):
            await add_handler(id_, profile=None, **PARAMS)
        await add_handler("c", profile=None, api_key="other", size=1)
        assert await call("get_matching_instances", "p") == ["a", "b"]

        await call("post_matching_instances", "p", ["b", "b"])

        assert await call("get_matching_instances", "p") == ["a"]
        assert [(type_, e["id"], e["profile_id"], e["params"]) for type_, e in recorder.events] == [
            ("event-handler-update", "b", "p", {})
        ]

    async def test_not_matching(self, call, profile):
        """Should change nothing if any of them doesn't match."""

        await add_handler("a", profile=None, **PARAMS)
        await add_handler("b", profile=None, api_key="other")
        with pytest.raises(core_api.APIError) as e:
            await call("post_matching_instances", "p", ["a", "b", "gone"])

        assert (e.value.status, e.value.code) == (400, "instances-not-matching")
        assert e.value.params == {"instances": ["b", "gone"]}
        assert event_handlers.get("a").get_profile_id() is None

    @pytest.mark.parametrize("func, args", [("get_matching_instances", ()), ("post_matching_instances", ([],))])
    async def test_unknown(self, call, func, args):
        with pytest.raises(core_api.APIError) as e:
            await call(func, "gone", *args)

        assert (e.value.status, e.value.code) == (404, "no-such-profile")


class TestDelete:
    async def test_waits_for_other_changes(self, call, profile):
        async with event_handlers.manager.lock:
            task = asyncio.create_task(call("delete_driver_profile", "p"))
            await asyncio.sleep(0.01)
            assert event_handlers.manager.get_profile("p")

        await task
        assert not event_handlers.manager.get_profile("p")

    async def test_ok(self, call, profile, recorder):
        await call("delete_driver_profile", "p")

        assert await call("get_driver_profiles") == []
        assert recorder.events == [("event-handler-profile-remove", {"id": "p"})]

    async def test_in_use(self, call, profile):
        await add_handler()
        with pytest.raises(core_api.APIError) as e:
            await call("delete_driver_profile", "p")

        assert (e.value.status, e.value.code, e.value.params) == (400, "profile-in-use", {"instances": ["a"]})


class TestPut:
    async def test_restore(self, call, profile, recorder):
        """Should rebuild only the handlers whose params change, and bring back those that missed their profile."""

        await call("post_driver_profiles", {"id": "same", "driver": DRIVER, "params": PARAMS})
        await add_handler("a")
        await add_handler("b", "same")
        await persist.replace("event_handlers", "c", {"driver": DRIVER, "profile_id": "new", "params": {}})
        c = await event_handlers.manager.add_or_keep({"id": "c", "driver": DRIVER, "profile_id": "new", "params": {}})
        assert c.get_error()
        recorder.events.clear()

        await call(
            "put_driver_profiles",
            [
                make_json("same", params=PARAMS),
                make_json("new", params={"size": 3}),
                make_json("missing", driver="does.not.Exist", from_the_future=1),
            ],
        )

        assert [(t, p["id"]) for t, p in recorder.events] == [
            ("event-handler-update", "a"),
            ("event-handler-update", "c"),
            ("event-handler-profile-remove", "p"),
            ("event-handler-profile-remove", "same"),
            ("event-handler-profile-add", "same"),
            ("event-handler-profile-add", "new"),
            ("event-handler-profile-add", "missing"),
        ]
        assert event_handlers.get("a").get_error() == "There is no profile p"
        assert event_handlers.get("c").get_error() is None
        assert {p["id"] for p in await persist.query("event_handler_profiles")} == {"same", "new", "missing"}
        assert (await call("get_driver_profiles"))[2]["error"]

    async def test_hidden_backup(self, call, profile):
        await call("put_driver_profiles", [profile])

        assert get_stored() == PARAMS

    async def test_backup_order(self, mock_api_request_maker):
        request = mock_api_request_maker("GET", "/", access_level=core_api.ACCESS_LEVEL_ADMIN)
        endpoints = await backup_api_funcs.get_backup_endpoints(request)
        paths = [e["path"] for e in sorted(endpoints, key=lambda e: e["order"])]

        assert paths.index("/peripheral-profiles") < paths.index("/peripherals")
        assert paths.index("/event-handler-profiles") == paths.index("/event-handlers") - 1


class TestInstances:
    @pytest.fixture
    def call_handlers(self, mock_api_request_maker):
        async def call(func: str, *args):
            request = mock_api_request_maker("PATCH", "/", access_level=core_api.ACCESS_LEVEL_ADMIN)
            return await getattr(event_handlers_api_funcs, func)(request, *args)

        return call

    async def test_choose_and_clear(self, call_handlers, profile):
        args = {"id": "a", "driver": DRIVER, "profile_id": "p", "params": {}}
        assert (await call_handlers("post_event_handlers", args))["profile_id"] == "p"

        assert (await call_handlers("patch_event_handler", "a", {"profile_id": None}))["profile_id"] is None
        assert "profile_id" not in await persist.get("event_handlers", "a")
        assert (await call_handlers("patch_event_handler", "a", {"profile_id": "p"}))["profile_id"] == "p"

    @pytest.mark.parametrize("own, api_key", [({}, "secret"), ({"api_key": "own"}, "own")])
    async def test_take_over_params(self, call_handlers, profile, own, api_key):
        """Without the profile, or in a copy without it, hidden secrets should stay what they were in use."""

        await add_handler(**own)
        args = {"profile_id": None, "params": HIDDEN}
        copy = await call_handlers("post_event_handlers", args | {"driver": DRIVER, "copy_of": "a"})
        await call_handlers("patch_event_handler", "a", args)

        for id_ in ("a", copy["id"]):
            assert event_handlers.get(id_).get_params() == {"api_key": api_key, "size": 1}

    async def test_wrong_profile(self, call_handlers, profile):
        await add_handler(profile=None)
        for func, args in (
            ("post_event_handlers", ({"driver": OTHER_DRIVER, "profile_id": "p"},)),
            ("patch_event_handler", ("a", {"profile_id": "gone"})),
        ):
            with pytest.raises(core_api.APIError) as e:
                await call_handlers(func, *args)
            assert (e.value.status, e.value.code, e.value.params) == (400, "invalid-field", {"field": "profile_id"})


@pytest.mark.parametrize(
    "func, args",
    [
        ("get_driver_profiles", ()),
        ("post_driver_profiles", ({},)),
        ("put_driver_profiles", ([],)),
        ("patch_driver_profile", ("p", {})),
        ("delete_driver_profile", ("p",)),
        ("get_matching_instances", ("p",)),
        ("post_matching_instances", ("p", [])),
    ],
)
async def test_only_admins(call, func, args):
    with pytest.raises(core_api.APIError) as e:
        await call(func, *args, level=core_api.ACCESS_LEVEL_NORMAL)

    assert e.value.status == 403
