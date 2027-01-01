import pytest

from qtoggleserver import persist
from qtoggleserver.core import ports as core_ports
from qtoggleserver.core import references as core_references
from qtoggleserver.core.events import handlers as event_handlers
from qtoggleserver.driver_profiles import references
from qtoggleserver.lib.filter_event_handler import FilterEventHandler


DRIVER = f"{__name__}.FilterHandler"
NEW_IDS = {"a.x": "b.x"}


class FilterHandler(FilterEventHandler):
    broken = False

    def __init__(self, **kwargs) -> None:
        super().__init__(**kwargs)
        if self.broken:
            raise OSError("no connection")

    async def process_event(self, event) -> None:
        pass


@pytest.fixture(autouse=True)
async def loaded_manager(mocker):
    mocker.patch.object(core_references, "_handlers", [])
    await event_handlers.init()
    references.init()
    yield
    for handler in list(event_handlers.get_all()):
        await event_handlers.remove(handler.get_id())
    for profile in list(event_handlers.manager.get_all_profiles()):
        await event_handlers.manager.remove_profile(profile.get_id())


async def add(id_, filter_=None, driver=DRIVER, **fields):
    params = {"filter": filter_} if filter_ else {}
    return await event_handlers.add({"id": id_, "driver": driver, "params": params, **fields})


@pytest.mark.parametrize(
    "old, new",
    [
        ({"port": {"id": "a.x"}}, {"port": {"id": "b.x"}}),
        ({"port": {"id": ["a.x", "c"], "value": 1}}, {"port": {"id": ["b.x", "c"], "value": 1}}),
        ({"port": {"value_expression": "NOT($a.x)"}}, {"port": {"value_expression": "NOT($b.x)"}}),
        ({"expression": "NOT($a.x)", "type": "port-add"}, {"expression": "NOT($b.x)", "type": "port-add"}),
    ],
)
async def test_filter(old, new):
    handler = await add("h", old)

    await core_ports.rename_ports(NEW_IDS)

    assert event_handlers.get("h") is not handler
    assert event_handlers.get("h").get_params() == {"filter": new}
    assert event_handlers.get("h").is_enabled()
    assert (await persist.get("event_handlers", "h"))["params"] == {"filter": new}


@pytest.mark.parametrize(
    "old, new",
    [
        ({"slave": {"name": "a"}}, {"slave": {"name": "b"}}),
        (
            {"slave": {"name": ["a", "c"], "attrs": {"tag": "a"}}},
            {"slave": {"name": ["b", "c"], "attrs": {"tag": "a"}}},
        ),
        ({"port": {"id": "a", "value_expression": "#a:x"}}, {"port": {"id": "a", "value_expression": "#b:x"}}),
        ({"expression": "AND(#a:x, $a.x)"}, {"expression": "AND(#b:x, $b.x)"}),
        ({"slave": {"attrs": {"tag": "a"}}}, None),
    ],
)
async def test_slave_name(old, new):
    await event_handlers.manager.add_profile({"id": "p", "driver": DRIVER, "params": {"filter": old}})
    handler = await add("h", old)

    await core_references.replace(core_references.Renames(port_ids=NEW_IDS, slave_names={"a": "b"}))

    assert (event_handlers.get("h") is handler) == (new is None)
    assert event_handlers.get("h").get_params() == {"filter": new or old}
    assert event_handlers.manager.get_profile("p").get_params() == {"filter": new or old}


@pytest.mark.parametrize(
    "old, new",
    [
        ({"peripheral": {"id": "a"}}, {"peripheral": {"id": "b"}}),
        (
            {"peripheral": {"id": ["a", "c"], "attrs": {"name": "a"}}},
            {"peripheral": {"id": ["b", "c"], "attrs": {"name": "a"}}},
        ),
        ({"peripheral": {"id": "a"}, "expression": "$a.x"}, {"peripheral": {"id": "b"}, "expression": "$b.x"}),
        ({"port": {"id": "a"}}, None),
        ({"slave": {"name": "a"}}, None),
    ],
)
async def test_peripheral_id(old, new):
    await event_handlers.manager.add_profile({"id": "p", "driver": DRIVER, "params": {"filter": old}})
    handler = await add("h", old)

    await core_references.replace(core_references.Renames(port_ids=NEW_IDS, peripheral_ids={"a": "b"}))

    assert (event_handlers.get("h") is handler) == (new is None)
    assert event_handlers.get("h").get_params() == {"filter": new or old}
    assert event_handlers.manager.get_profile("p").get_params() == {"filter": new or old}


@pytest.mark.parametrize("filter_", [None, {"type": "port-add"}, {"port": {"id": "a"}}, {"expression": "$a.xy"}])
async def test_unrelated(filter_):
    """Should leave a handler running if nothing changes for it."""

    handler = await add("h", filter_)

    await core_ports.rename_ports(NEW_IDS)

    assert event_handlers.get("h") is handler


async def test_profile(mocker):
    """Should change the profile, rebuild the handlers that use it, and tell consumers about both."""

    await event_handlers.manager.add_profile(
        {"id": "p", "driver": DRIVER, "params": {"filter": {"port": {"id": "a.x"}}}, "display_name": "P"}
    )
    handler = await add("h", profile_id="p")
    trigger = mocker.patch("qtoggleserver.core.events.trigger")

    await core_ports.rename_ports(NEW_IDS)

    profile = event_handlers.manager.get_profile("p")
    assert profile.get_params() == {"filter": {"port": {"id": "b.x"}}}
    assert profile.get_display_name() == "P"
    assert (await persist.get("event_handler_profiles", "p"))["params"] == profile.get_params()
    assert [c.args[0].get_type() for c in trigger.call_args_list] == ["event-handler-profile-update"]
    assert event_handlers.get("h") is not handler
    assert event_handlers.get("h").get_params() == {}
    assert event_handlers.get("h")._filter == {"port": {"id": "b.x"}}


async def test_others_go_on(caplog):
    """Should go on with the other handlers if the driver of one is missing."""

    await event_handlers.manager.add_or_keep({"id": "missing", "driver": "no.such.Handler", "params": {}})
    await add("h", {"port": {"id": "a.x"}})

    await core_ports.rename_ports(NEW_IDS)

    assert event_handlers.get("h").get_params() == {"filter": {"port": {"id": "b.x"}}}
    assert "failed to replace references" in caplog.text


async def test_handler_that_cannot_run(mocker):
    """Should keep the new ids, even if the handler can't be created now."""

    await add("h", {"port": {"id": "a.x"}})
    mocker.patch.object(FilterHandler, "broken", True)

    for new_ids in (NEW_IDS, {"b.x": "c.x"}):
        await core_ports.rename_ports(new_ids)

    assert event_handlers.get("h").get_error()
    assert event_handlers.get("h").get_params() == {"filter": {"port": {"id": "c.x"}}}
    assert (await persist.get("event_handlers", "h"))["params"] == {"filter": {"port": {"id": "c.x"}}}


async def test_disabled_handler():
    await add("h", {"port": {"id": "a.x"}}, enabled=False, display_name="H")

    await core_ports.rename_ports(NEW_IDS)

    assert event_handlers.get("h").get_params() == {"filter": {"port": {"id": "b.x"}}}
    assert not event_handlers.get("h").is_enabled()
    assert event_handlers.get("h").get_display_name() == "H"


async def test_failing_profile(mocker, caplog):
    """Should go on with the handlers if a profile can't be changed."""

    filter_ = {"port": {"id": "a.x"}}
    await event_handlers.manager.add_profile({"id": "p", "driver": DRIVER, "params": {"filter": filter_}})
    await add("h", filter_)
    mocker.patch.object(event_handlers.manager, "update_profile", side_effect=OSError)

    await core_ports.rename_ports(NEW_IDS)

    assert "failed to replace references in" in caplog.text
    assert event_handlers.get("h").get_params() == {"filter": {"port": {"id": "b.x"}}}
