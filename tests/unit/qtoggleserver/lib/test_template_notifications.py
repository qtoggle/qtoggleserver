import asyncio

from unittest import mock

import pytest

from qtoggleserver.core import events as core_events
from qtoggleserver.core.drivers import InvalidParamError
from qtoggleserver.lib import fake_events
from qtoggleserver.lib.template_notifications import TemplateNotificationsHandler
from qtoggleserver.peripherals import events as peripherals_events
from qtoggleserver.slaves.devices import Slave
from qtoggleserver.utils import expressions as expressions_utils
from tests.unit.qtoggleserver.mock.peripherals import make_mock_peripheral


class ConcreteTemplateNotificationsHandler(TemplateNotificationsHandler):
    pass


class TestTemplateNotificationsCommonContext:
    async def test_values_from_build_context(self, mock_num_port1, mocker):
        """Should take port values, port read and written values, port attrs and device attrs from `build_context()`,
        so that templates see every port's values, even for ports the handler has seen no event for."""

        mocker.patch.object(mock_num_port1, "get_last_value", return_value=60)
        mocker.patch.object(mock_num_port1, "get_last_read_value", return_value=40)
        mocker.patch.object(mock_num_port1, "get_last_written_value", return_value=60)
        mocker.patch("qtoggleserver.core.ports.get_all", return_value=[mock_num_port1])

        handler = ConcreteTemplateNotificationsHandler()
        context = await handler.get_common_context(core_events.FullUpdate())

        assert context["port_values"] == {"nid1": 60}
        assert context["port_read_values"] == {"nid1": 40}
        assert context["port_written_values"] == {"nid1": 60}
        assert context["port_attrs"]["nid1"] == await mock_num_port1.get_attrs()
        assert "device_attrs" in context

    async def test_port_event_value_is_event_value(self, mock_num_port1, mocker):
        """Should give a port event's template the value the event carries, also as the port's last read value, while
        `port_values` keeps the port's last value."""

        mocker.patch.object(mock_num_port1, "get_attrs", new=mocker.AsyncMock(return_value={}))
        mocker.patch("qtoggleserver.core.ports.get_all", return_value=[mock_num_port1])
        mocker.patch("qtoggleserver.lib.template_notifications.core_main.is_ready", return_value=True)
        mock_num_port1.set_read_value(5)
        event = core_events.PortUpdate(mock_num_port1)
        await event.init_params()

        # Changed again before the event is handled
        mock_num_port1.set_read_value(6)
        mocker.patch.object(mock_num_port1, "get_last_value", return_value=60)

        handler = ConcreteTemplateNotificationsHandler(skip_startup=False)
        mocker.patch.object(handler, "push_template_message", new=mocker.AsyncMock())
        await handler.process_event(event)

        context = handler.push_template_message.call_args.args[1]
        assert context["value"] == 5
        assert context["port_read_values"]["nid1"] == 5
        assert context["port_values"]["nid1"] == 60

    async def test_same_context_as_filter(self, mock_num_port1, mocker):
        """Should render templates with the same expression context that the filter used."""

        mocker.patch.object(mock_num_port1, "get_attrs", new=mocker.AsyncMock(return_value={}))
        mocker.patch("qtoggleserver.core.ports.get_all", return_value=[mock_num_port1])
        mocker.patch("qtoggleserver.lib.template_notifications.core_main.is_ready", return_value=True)
        build_context = mocker.patch(
            "qtoggleserver.utils.expressions.build_context", wraps=expressions_utils.build_context
        )

        handler = ConcreteTemplateNotificationsHandler(skip_startup=False, filter={"expression": "EQ($nid1, 10)"})
        mocker.patch.object(handler, "push_template_message", new=mocker.AsyncMock())
        mock_num_port1.set_read_value(10)
        await handler.process_event(core_events.ValueChange(9, 10, mock_num_port1))

        build_context.assert_called_once()
        context = handler.push_template_message.call_args.args[1]
        assert context["port_read_values"]["nid1"] == 10

    async def test_value_change_uses_event_values(self, mock_num_port1, mocker):
        """Should give a value change template the event's own old and new values, even if the port has changed again
        by the time the event is handled."""

        mocker.patch.object(mock_num_port1, "get_attrs", new=mocker.AsyncMock(return_value={}))
        mocker.patch("qtoggleserver.core.ports.get_all", return_value=[mock_num_port1])
        mocker.patch("qtoggleserver.lib.template_notifications.core_main.is_ready", return_value=True)
        mock_num_port1.set_read_value(9)

        handler = ConcreteTemplateNotificationsHandler(skip_startup=False)
        mocker.patch.object(handler, "push_template_message", new=mocker.AsyncMock())
        await handler.process_event(core_events.ValueChange(9, 10, mock_num_port1))

        context = handler.push_template_message.call_args.args[1]
        assert (context["old_value"], context["new_value"]) == (9, 10)

    async def test_port_remove_context(self, mock_num_port1, mocker):
        """Should keep a removed port in the template context of its removal, with the attrs its removal reports."""

        mocker.patch.object(mock_num_port1, "get_attrs", new=mocker.AsyncMock(return_value={"display_name": "B"}))
        mocker.patch("qtoggleserver.core.ports.get_all", return_value=[])
        mocker.patch("qtoggleserver.lib.template_notifications.core_main.is_ready", return_value=True)
        mock_num_port1.set_read_value(5)

        handler = ConcreteTemplateNotificationsHandler(skip_startup=False)
        handler._port_attrs = {"nid1": {"display_name": "A"}}
        mocker.patch.object(handler, "push_template_message", new=mocker.AsyncMock())
        await handler.process_event(core_events.PortRemove(mock_num_port1))

        context = handler.push_template_message.call_args.args[1]
        assert context["value"] == 5
        assert context["attrs"] == {"display_name": "A"}
        assert context["port_attrs"] == {"nid1": {"display_name": "A"}}
        assert context["port_read_values"] == {"nid1": 5}
        assert context["port_values"] == {"nid1": 5}

    @pytest.mark.parametrize("fake", [False, True])
    async def test_port_rename(self, mock_num_port1, mocker, fake):
        mocker.patch("qtoggleserver.lib.template_notifications.core_main.is_ready", return_value=True)
        handler = ConcreteTemplateNotificationsHandler(skip_startup=False)
        mocker.patch.object(handler, "push_message", new=mocker.AsyncMock())
        if fake:
            event = fake_events.make("port-rename", {"id": "nid1", "new_id": "new"})
            await handler.process_fake_event(event)
            title = "[Test] nid1 has been renamed to new"
        else:
            event = core_events.PortRename("old", "nid1")
            await handler.process_event(event)
            title = "old has been renamed to nid1"

        handler.push_message.assert_awaited_once_with(event, title=title, body=None)
        assert ("new" in handler._port_attrs) is False

    async def test_default_value_change_title_uses_event_value(self, mock_num_port1, mocker):
        """Should show the event's new value in the default value change title, even if the port has changed again
        by the time the event is handled."""

        mocker.patch.object(mock_num_port1, "get_attrs", new=mocker.AsyncMock(return_value={}))
        mocker.patch("qtoggleserver.core.ports.get_all", return_value=[mock_num_port1])
        mocker.patch("qtoggleserver.lib.template_notifications.core_main.is_ready", return_value=True)
        mock_num_port1.set_read_value(9)  # changed back before the event is handled

        handler = ConcreteTemplateNotificationsHandler(skip_startup=False)
        mocker.patch.object(handler, "push_message", new=mocker.AsyncMock())
        await handler.process_event(core_events.ValueChange(9, 10, mock_num_port1))

        title = handler.push_message.call_args.kwargs["title"]
        assert title == f"{await mock_num_port1.get_pretty_name()} is {await mock_num_port1.get_pretty_value(10)}"

    async def test_no_password_hashes(self, mocker):
        """Should keep password hashes out of a device update template's attrs and device attrs."""

        mocker.patch(
            "qtoggleserver.core.device.attrs.to_json",
            new=mocker.AsyncMock(return_value={"name": "d", "x_password_hash": "h"}),
        )
        mocker.patch(
            "qtoggleserver.core.device.attrs.get_attrs",
            new=mocker.AsyncMock(return_value={"name": "d", "x_password_hash": "h"}),
        )
        mocker.patch("qtoggleserver.lib.template_notifications.core_main.is_ready", return_value=True)
        event = core_events.DeviceUpdate()
        await event.init_params()

        handler = ConcreteTemplateNotificationsHandler(skip_startup=False)
        mocker.patch.object(handler, "push_template_message", new=mocker.AsyncMock())
        await handler.process_event(event)

        context = handler.push_template_message.call_args.args[1]
        assert context["new_attrs"] == {"name": "d"}
        assert context["device_attrs"] == {"name": "d"}


class TestTemplateNotificationsTemplates:
    async def test_by_event_type(self):
        """Should replace the default templates only for the given event types, where null means no message."""

        handler = ConcreteTemplateNotificationsHandler(
            templates={"value-change": "changed", "port-add": {"title": "added"}, "port-remove": None}
        )
        context = {"port": mock.Mock(get_pretty_name=lambda: "Lamp")}

        assert await handler.render("value-change", context) == "changed"
        assert await handler.render("port-add", context) == {"title": "added"}
        assert await handler.render("port-remove", context) is None
        assert (await handler.render("port-update", context))["title"] == "Lamp has been updated"

    async def test_one_for_all(self):
        """Should use the single template for all event types, even if there are others by event type."""

        handler = ConcreteTemplateNotificationsHandler(template="text", templates={"value-change": "changed"})

        assert {await handler.render(t, {}) for t in handler.DEFAULT_TEMPLATES} == {"text"}

    async def test_driver_without_newer_event_types(self, mocker):
        """Should have no message for the types a driver doesn't know, unless there is a template for all."""

        mocker.patch.object(ConcreteTemplateNotificationsHandler, "DEFAULT_TEMPLATES", {"value-change": None})

        assert await ConcreteTemplateNotificationsHandler().render("peripheral-update", {}) is None
        assert await ConcreteTemplateNotificationsHandler(template="text").render("peripheral-update", {}) == "text"

    async def test_peripheral(self, mocker):
        """Should send the message of a peripheral that goes offline, with its display name or its id."""

        handler = ConcreteTemplateNotificationsHandler(
            template={"title": "Offline", "body": "{{peripheral.get_pretty_name()}} can't be reached."},
            filter={"peripheral": {"attr_transitions": {"online": {"from": True, "to": False}}}},
            skip_startup=False,
        )
        mocker.patch.object(handler, "push_message")
        p = make_mock_peripheral(name="p1")
        for display_name in ("", "Inverter"):
            p.set_display_name(display_name)
            for online in (True, False):
                p._enabled, p._online = True, online
                event = peripherals_events.PeripheralUpdate(p)
                await event.init_params()
                await handler.process_event(event)

        bodies = [c.kwargs["body"] for c in handler.push_message.call_args_list]
        assert bodies == ["p1 can't be reached.", "Inverter can't be reached."]


class TestTemplateNotificationsSkipStartup:
    @pytest.mark.parametrize(
        "skip_startup, ready, uptime, accepted",
        [
            (True, False, 100, False),
            (True, True, 0.5, True),
            (60, True, 59, False),
            (60, True, 61, True),
            (False, False, 0.5, True),
        ],
    )
    async def test_accepts(self, mocker, skip_startup, ready, uptime, accepted):
        """Should wait for the server to be ready, and only for numbers also until that many seconds have passed."""

        mocker.patch("qtoggleserver.core.main.is_ready", return_value=ready)
        mocker.patch("qtoggleserver.core.main.uptime", return_value=uptime)
        handler = ConcreteTemplateNotificationsHandler(skip_startup=skip_startup)

        assert await handler.accepts(core_events.FullUpdate(), (None, None), {}, {}, {}, {}, {}) is accepted


class TestTemplateNotificationsParams:
    @pytest.mark.parametrize(
        "params",
        [
            {},
            {"template": "{{port.get_id()}}", "skip_startup": 60, "filter": {"port": {"value": True}}},
            {"template": {"title": "A title"}, "skip_startup": False},
            {
                "templates": {
                    "value-change": {"title": "A title", "body": None},
                    "port-add": "text",
                    "port-remove": None,
                }
            },
        ],
    )
    def test_ok(self, params):
        ConcreteTemplateNotificationsHandler.check_params(params)

    @pytest.mark.parametrize(
        "params, name",
        [
            ({"template": {"body": "no title"}}, "template"),
            ({"templates": {"value-changed": "text"}}, "templates"),
            ({"skip_startup": -1}, "skip_startup"),
            ({"filter": {"port_value": 5}}, "filter"),
        ],
    )
    def test_wrong(self, params, name):
        with pytest.raises(InvalidParamError) as e:
            ConcreteTemplateNotificationsHandler.check_params(params)

        assert e.value.name == name


class TestTemplateNotificationsTest:
    @pytest.fixture
    def make_handler(self, mock_num_port1, mocker):
        mocker.patch.object(mock_num_port1, "get_attrs", new=mocker.AsyncMock(return_value={}))
        mocker.patch("qtoggleserver.core.ports.get_all", return_value=[mock_num_port1])
        mocker.patch.object(mock_num_port1, "get_last_value", return_value=5)

        def make(**params) -> ConcreteTemplateNotificationsHandler:
            handler = ConcreteTemplateNotificationsHandler(**params)
            mocker.patch.object(handler, "push_message", new=mocker.AsyncMock())
            return handler

        return make

    async def test_message(self, make_handler, mock_num_port1):
        """Should send a marked message, whatever the filter and the startup say, with the fake value."""

        handler = make_handler(
            template={"title": "{{old_value}} to {{new_value}}", "body": "{{port_values['nid1']}}"},
            filter={"port": {"id": "nid1", "value": 100}},
            skip_startup=True,
        )
        event = fake_events.make("value-change", {"id": "nid1", "value": 7, "old_value": 5})

        await handler.handle_fake_event(event)

        handler.push_message.assert_awaited_once_with(event, title="[Test] 5.0 to 7.0", body="7.0")

        # Real events are still filtered, and their messages have no mark
        assert not handler.is_event_fake()
        await handler.process_event(event)
        handler.push_message.assert_awaited_once()

    async def test_errors(self, make_handler, mock_num_port1):
        """Should let the errors of templates and of the delivery through, and be ready for the next event."""

        event = fake_events.make("value-change", {"id": "nid1", "value": 7, "old_value": 5})

        with pytest.raises(Exception, match="nope"):
            await make_handler(template="{{nope.nope}}").handle_fake_event(event)
        with pytest.raises(ValueError, match="no template"):
            await make_handler(templates={"value-change": None}).handle_fake_event(event)

        handler = make_handler(template="Hello")
        handler.push_message.side_effect = RuntimeError("no network")
        with pytest.raises(RuntimeError, match="no network"):
            await handler.handle_fake_event(event)
        assert not handler.is_event_fake()

    async def test_between_events(self, make_handler, mock_num_port1, mocker):
        """Should wait for the event being handled, and not mix with it."""

        mocker.patch("qtoggleserver.lib.template_notifications.core_main.is_ready", return_value=True)
        handler = make_handler(template="{{new_value}}")
        handler._processing_lock = asyncio.locks.Lock()  # the port fixtures replace `asyncio.Lock`
        pushing, go_on = asyncio.Event(), asyncio.Event()

        async def push_message(event: core_events.Event, title: str) -> None:
            titles.append(f"{title} starts")
            pushing.set()
            await go_on.wait()
            await asyncio.sleep(0.01)
            titles.append(f"{title} ends")

        titles = []
        handler.push_message.side_effect = push_message
        handler.handle_event(core_events.ValueChange(5, 6, mock_num_port1))
        await pushing.wait()
        handler.handle_event(core_events.ValueChange(6, 8, mock_num_port1))
        test_task = asyncio.create_task(
            handler.handle_fake_event(fake_events.make("value-change", {"id": "nid1", "value": 7, "old_value": 5}))
        )
        await asyncio.sleep(0)
        go_on.set()
        await test_task
        await handler.stop()

        assert titles == [f"{title} {step}" for title in ("6", "[Test] 7.0", "8") for step in ("starts", "ends")]

    async def test_offline(self, make_handler, mock_num_port1):
        """Should use the fake attributes, without mistaking them later for what was real."""

        handler = make_handler(
            template="{{old_attrs['online']}} to {{new_attrs['online']}}, {{port_values['nid1']}}",
            filter={"port": {"attr_transitions": {"online": {"from": True, "to": False}}}},
            skip_startup=False,
        )
        online = fake_events.make("port-update", {"id": "nid1", "online": True, "value": 5})
        offline = fake_events.make("port-update", {"id": "nid1", "online": False, "value": 7})
        await handler.process_event(online)

        await handler.handle_fake_event(offline)
        await handler.handle_fake_event(offline)
        assert [c.kwargs["title"] for c in handler.push_message.await_args_list] == ["[Test] True to False, 7"] * 2

        handler.push_message.reset_mock()
        await handler.process_event(offline)
        handler.push_message.assert_awaited_once()

    async def test_peripheral(self, make_handler, mocker):
        peripheral = make_mock_peripheral(display_name="Inverter")
        mocker.patch("qtoggleserver.peripherals.get", return_value=peripheral)
        handler = make_handler(
            template="{{peripheral.get_pretty_name()}}: {{old_attrs['online']}} to {{new_attrs['online']}}",
            skip_startup=False,
        )

        await handler.process_event(fake_events.make("peripheral-update", {"id": "inverter", "online": True}))
        for params, title in (
            ({"online": False}, "Inverter: True to False"),
            ({"online": False, "display_name": "Other"}, "Other: True to False"),
            ({}, "Inverter: True to "),
        ):
            await handler.handle_fake_event(fake_events.make("peripheral-update", {"id": "inverter"} | params))
            assert handler.push_message.await_args.kwargs["title"] == f"[Test] {title}"
        assert peripheral.get_pretty_name() == "Inverter"

    async def test_port_payload(self, make_handler, mock_num_port1):
        """Should describe the port as the event does, and as it is for the rest."""

        handler = make_handler(
            template="{{port.get_pretty_name()}} {{port.get_pretty_value(8)}} {{port_values['nid1']}} {{port.get_id()}}"
        )

        await handler.handle_fake_event(
            fake_events.make("port-update", {"id": "nid1", "display_name": "Power", "unit": "W"})
        )
        assert handler.push_message.await_args.kwargs["title"] == "[Test] Power 8W 5 nid1"
        assert await mock_num_port1.get_pretty_name() == "nid1"

    @pytest.mark.parametrize("value, text", [(7, "7.0 7.0 7.0"), (None, "unknown None None")])
    @pytest.mark.parametrize("type_", ["port-update", "value-change"])
    async def test_port_payload_value(self, make_handler, mock_num_port1, type_, value, text):
        """Should show the value of the event wherever templates ask for it, instead of the actual one."""

        mock_num_port1.set_read_value(5)
        handler = make_handler(
            template="{{port.get_pretty_value()}} {{port.get_last_read_value()}} {{port.get_last_value()}}"
        )

        await handler.handle_fake_event(fake_events.make(type_, {"id": "nid1", "value": value}))

        assert handler.push_message.await_args.kwargs["title"] == f"[Test] {text}"
        assert mock_num_port1.get_last_value() == mock_num_port1.get_last_read_value() == 5

    async def test_slave(self, make_handler, mocker):
        slave = Slave("hub", "http", "hub", 80, "", attrs={"display_name": "Hub"})
        mocker.patch("qtoggleserver.slaves.devices.get", return_value=slave)
        handler = make_handler(template="{{slave.get_pretty_name()}}: {{new_attrs}} {{slave.is_online()}}")

        params = {"name": "hub", "online": True, "attrs": {"display_name": "Other"}}
        await handler.handle_fake_event(fake_events.make("slave-device-update", params))
        await handler.handle_fake_event(fake_events.make("slave-device-update", {"name": "hub"}))

        titles = [c.kwargs["title"] for c in handler.push_message.await_args_list]
        assert titles == [
            "[Test] Other: {'name': 'hub', 'online': True, 'display_name': 'Other'} True",
            "[Test] Hub: {'name': 'hub'} False",
        ]
        assert (slave.get_pretty_name(), slave.is_online()) == ("Hub", False)
