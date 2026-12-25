from unittest import mock

import pytest

from qtoggleserver.core import events as core_events
from qtoggleserver.lib.template_notifications import TemplateNotificationsHandler
from qtoggleserver.utils import expressions as expressions_utils
from qtoggleserver.utils.drivers import InvalidParamError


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
        await handler.handle_event(event)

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
        await handler.handle_event(core_events.ValueChange(9, 10, mock_num_port1))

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
        await handler.handle_event(core_events.ValueChange(9, 10, mock_num_port1))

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
        await handler.handle_event(core_events.PortRemove(mock_num_port1))

        context = handler.push_template_message.call_args.args[1]
        assert context["value"] == 5
        assert context["attrs"] == {"display_name": "A"}
        assert context["port_attrs"] == {"nid1": {"display_name": "A"}}
        assert context["port_read_values"] == {"nid1": 5}
        assert context["port_values"] == {"nid1": 5}

    async def test_default_value_change_title_uses_event_value(self, mock_num_port1, mocker):
        """Should show the event's new value in the default value change title, even if the port has changed again
        by the time the event is handled."""

        mocker.patch.object(mock_num_port1, "get_attrs", new=mocker.AsyncMock(return_value={}))
        mocker.patch("qtoggleserver.core.ports.get_all", return_value=[mock_num_port1])
        mocker.patch("qtoggleserver.lib.template_notifications.core_main.is_ready", return_value=True)
        mock_num_port1.set_read_value(9)  # changed back before the event is handled

        handler = ConcreteTemplateNotificationsHandler(skip_startup=False)
        mocker.patch.object(handler, "push_message", new=mocker.AsyncMock())
        await handler.handle_event(core_events.ValueChange(9, 10, mock_num_port1))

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
        await handler.handle_event(event)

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
