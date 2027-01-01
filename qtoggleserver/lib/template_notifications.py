import abc
import logging

from datetime import datetime

from qtoggleserver.conf import metadata, settings
from qtoggleserver.core import device
from qtoggleserver.core import events as core_events
from qtoggleserver.core import main as core_main
from qtoggleserver.core import ports as core_ports
from qtoggleserver.core.typing import Attribute, Attributes, NullablePortValue
from qtoggleserver.peripherals import Peripheral
from qtoggleserver.slaves import devices as slaves_devices
from qtoggleserver.utils import template as template_utils

from .filter_event_handler import EVENT_TYPE_CHOICES, FilterEventHandler


logger = logging.getLogger(__name__)

_TEMPLATE_ATTRDEF = {
    "type": "union",
    "variants": [
        {"type": "string"},
        {
            "type": "object",
            "display_name": "Title and Body",
            "properties": {
                "title": {"type": "string", "required": True, "display_name": "Title"},
                "body": {"type": "string", "nullable": True, "display_name": "Body"},
            },
        },
    ],
}


class TemplateNotificationsHandler(FilterEventHandler, metaclass=abc.ABCMeta):
    DEFAULT_TEMPLATES = {  # TODO: i18n
        "value-change": {
            "title": "{{port.get_pretty_name()}} is {{port.get_pretty_value(new_value)}}",
            "body": (
                "Port {{port.get_pretty_name()}} was {{port.get_pretty_value(old_value)}} "
                "and is now {{port.get_pretty_value(new_value)}}."
            ),
        },
        "port-update": {
            "title": "{{port.get_pretty_name()}} has been updated",
            "body": "Port {{port.get_pretty_name()}} attributes have been updated.",
        },
        "port-add": {"title": "{{port.get_pretty_name()}} has been added", "body": None},
        "port-remove": {"title": "{{port.get_pretty_name()}} has been removed", "body": None},
        "port-rename": {"title": "{{old_id}} has been renamed to {{new_id}}", "body": None},
        "device-update": {
            "title": "{{device.get_pretty_name()}} has been updated",
            "body": "Device {{device.get_pretty_name()}} attributes have been updated.",
        },
        "full-update": {
            "title": "{{device.get_pretty_name()}} has been updated",
            "body": "Device {{device.get_pretty_name()}} has been fully updated.",
        },
        "slave-device-update": {
            "title": "{{slave.get_pretty_name()}} has been updated",
            "body": "Device {{slave.get_pretty_name()}} attributes have been updated.",
        },
        "slave-device-add": {"title": "{{slave.get_pretty_name()}} has been added", "body": None},
        "slave-device-remove": {"title": "{{slave.get_pretty_name()}} has been removed", "body": None},
        "peripheral-update": {
            "title": "{{peripheral.get_pretty_name()}} has been updated",
            "body": "Peripheral {{peripheral.get_pretty_name()}} has been updated.",
        },
        "peripheral-add": {"title": "{{peripheral.get_pretty_name()}} has been added", "body": None},
        "peripheral-remove": {"title": "{{peripheral.get_pretty_name()}} has been removed", "body": None},
    }

    PARAMS = {
        "template": _TEMPLATE_ATTRDEF
        | {
            "display_name": "Template",
            "description": "The template of all messages, as a text or as a title and a body.",
        },
        "templates": {
            "type": "object",
            "keys": {"type": "string", "choices": EVENT_TYPE_CHOICES},
            "values": _TEMPLATE_ATTRDEF | {"nullable": True},
            "display_name": "Templates by Event Type",
            "description": (
                "The templates of messages, by event type, instead of the default ones. Ignored when there is a "
                "template for all messages."
            ),
        },
        "skip_startup": {
            "type": "union",
            "variants": [{"type": "boolean"}, {"type": "number", "min": 0}],
            "display_name": "Skip Startup",
            "description": (
                "Ignore events until the server is ready. With a number, also until that many seconds have passed "
                "since the server started."
            ),
        },
    }

    logger = logger

    def __init__(
        self,
        *,
        template: str | dict[str, str | None] | None = None,
        templates: dict[str, str | dict[str, str | None] | None] | None = None,
        skip_startup: int | bool = True,
        **kwargs,
    ) -> None:
        self._skip_startup: int | bool = skip_startup

        # "template" has the highest precedence; then comes "templates" and then comes "DEFAULT_TEMPLATES"
        if template is not None:
            templates = {c["value"]: template for c in EVENT_TYPE_CHOICES}
        templates = self.DEFAULT_TEMPLATES | (templates or {})

        # Convert template strings to templates
        self._templates: dict[str, template_utils.Template | dict[str, template_utils.Template | None] | None] = {}
        for type_, ts in templates.items():
            if isinstance(ts, dict):
                self._templates[type_] = {}
                for k, t in ts.items():
                    self._templates[type_][k] = template_utils.make(t) if t is not None else None
            elif isinstance(ts, str):
                self._templates[type_] = template_utils.make(ts)
            else:
                self._templates[type_] = None

        super().__init__(**kwargs)

    async def render(self, event_type: str, context: dict) -> str | dict[str, str] | None:
        template = self._templates.get(event_type)  # drivers may have no default template for some types

        if isinstance(template, dict):
            return {k: await t.render_async(context) if t is not None else None for k, t in template.items()}
        elif isinstance(template, template_utils.Template):
            return await template.render_async(context)
        else:
            return None

    async def get_common_context(self, event: core_events.Event) -> dict:
        timestamp = event.get_timestamp()
        if timestamp:
            moment = datetime.fromtimestamp(timestamp)
        else:
            moment = None

        # The same values that the filter saw
        eval_context = await self.get_eval_context(event)

        return {
            "event": event,
            "type": event.get_type(),
            "timestamp": timestamp,
            "moment": moment,
            "pretty_moment": moment.strftime("%c") if moment else "",
            "public_url": settings.public_url,
            "device_attrs": eval_context.device_attrs,
            "port_values": eval_context.port_values,
            "port_read_values": eval_context.port_read_values,
            "port_written_values": eval_context.port_written_values,
            "port_attrs": eval_context.port_attrs,
            "metadata": metadata.get_all(),
        }

    async def push_message(self, event: core_events.Event, title: str, body: str | None = None, **kwargs) -> None:
        pass

    async def push_template_message(self, event: core_events.Event, context: dict) -> None:
        rendered = await self.render(event.get_type(), context)
        if isinstance(rendered, str):
            rendered = {"title": rendered}
        if self.is_event_fake():
            if rendered is None:
                raise ValueError(f"no template for {event.get_type()} events")
            rendered["title"] = f"[Test] {rendered['title']}"
        if rendered is not None:
            await self.push_message(event, **rendered)

    def supports_fake_events(self) -> bool:
        return True

    async def accepts(self, *args, **kwargs) -> bool:
        # Skip notifications during startup
        if self._skip_startup:
            if not core_main.is_ready():
                return False

            # `True` is not a number of seconds, although Python counts it as 1
            if self._skip_startup is not True and core_main.uptime() < self._skip_startup:
                return False

        return await super().accepts(*args, **kwargs)

    async def on_value_change(
        self,
        event: core_events.Event,
        port: core_ports.BasePort,
        old_value: NullablePortValue,
        new_value: NullablePortValue,
        attrs: Attributes,
    ) -> None:
        context = await self.get_common_context(event)
        context.update({"port": port, "old_value": old_value, "new_value": new_value, "attrs": attrs})

        await self.push_template_message(event, context)

    async def on_port_update(
        self,
        event: core_events.Event,
        port: core_ports.BasePort,
        value: NullablePortValue,
        old_attrs: Attributes,
        new_attrs: Attributes,
        changed_attrs: dict[str, tuple[Attribute, Attribute]],
        added_attrs: Attributes,
        removed_attrs: Attributes,
    ) -> None:
        context = await self.get_common_context(event)
        context.update(
            {
                "port": port,
                "old_attrs": old_attrs,
                "new_attrs": new_attrs,
                "changed_attrs": changed_attrs,
                "added_attrs": added_attrs,
                "removed_attrs": removed_attrs,
                "value": value,
            }
        )

        await self.push_template_message(event, context)

    async def on_port_add(
        self, event: core_events.Event, port: core_ports.BasePort, value: NullablePortValue, attrs: Attributes
    ) -> None:
        context = await self.get_common_context(event)
        context.update({"port": port, "attrs": attrs, "value": value})

        await self.push_template_message(event, context)

    async def on_port_remove(
        self, event: core_events.Event, port: core_ports.BasePort, value: NullablePortValue, attrs: Attributes
    ) -> None:
        context = await self.get_common_context(event)
        context.update({"port": port, "attrs": attrs, "value": value})

        await self.push_template_message(event, context)

    async def on_port_rename(
        self, event: core_events.Event, port: core_ports.BasePort | None, old_id: str, new_id: str, attrs: Attributes
    ) -> None:
        context = await self.get_common_context(event)
        context.update({"port": port, "old_id": old_id, "new_id": new_id, "attrs": attrs})

        await self.push_template_message(event, context)

    async def on_device_update(
        self,
        event: core_events.Event,
        old_attrs: Attributes,
        new_attrs: Attributes,
        changed_attrs: dict[str, tuple[Attribute, Attribute]],
        added_attrs: Attributes,
        removed_attrs: Attributes,
    ) -> None:
        context = await self.get_common_context(event)
        context.update(
            {
                "device": device,
                "old_attrs": old_attrs,
                "new_attrs": new_attrs,
                "changed_attrs": changed_attrs,
                "added_attrs": added_attrs,
                "removed_attrs": removed_attrs,
            }
        )

        await self.push_template_message(event, context)

    async def on_full_update(self, event: core_events.Event) -> None:
        context = await self.get_common_context(event)

        await self.push_template_message(event, context)

    async def on_slave_device_update(
        self,
        event: core_events.Event,
        slave: slaves_devices.Slave,
        old_attrs: Attributes,
        new_attrs: Attributes,
        changed_attrs: dict[str, tuple[Attribute, Attribute]],
        added_attrs: Attributes,
        removed_attrs: Attributes,
    ) -> None:
        context = await self.get_common_context(event)
        context.update(
            {
                "slave": slave,
                "old_attrs": old_attrs,
                "new_attrs": new_attrs,
                "changed_attrs": changed_attrs,
                "added_attrs": added_attrs,
                "removed_attrs": removed_attrs,
            }
        )

        await self.push_template_message(event, context)

    async def on_slave_device_add(
        self, event: core_events.Event, slave: slaves_devices.Slave, attrs: Attributes
    ) -> None:
        context = await self.get_common_context(event)
        context.update({"slave": slave, "attrs": attrs})

        await self.push_template_message(event, context)

    async def on_slave_device_remove(
        self, event: core_events.Event, slave: slaves_devices.Slave, attrs: Attributes
    ) -> None:
        context = await self.get_common_context(event)
        context.update({"slave": slave, "attrs": attrs})

        await self.push_template_message(event, context)

    async def on_peripheral_update(
        self,
        event: core_events.Event,
        peripheral: Peripheral,
        old_attrs: Attributes,
        new_attrs: Attributes,
        changed_attrs: dict[str, tuple[Attribute, Attribute]],
        added_attrs: Attributes,
        removed_attrs: Attributes,
    ) -> None:
        context = await self.get_common_context(event)
        context.update(
            {
                "peripheral": peripheral,
                "old_attrs": old_attrs,
                "new_attrs": new_attrs,
                "changed_attrs": changed_attrs,
                "added_attrs": added_attrs,
                "removed_attrs": removed_attrs,
            }
        )

        await self.push_template_message(event, context)

    async def on_peripheral_add(self, event: core_events.Event, peripheral: Peripheral, attrs: Attributes) -> None:
        context = await self.get_common_context(event)
        context.update({"peripheral": peripheral, "attrs": attrs})

        await self.push_template_message(event, context)

    async def on_peripheral_remove(self, event: core_events.Event, peripheral: Peripheral, attrs: Attributes) -> None:
        context = await self.get_common_context(event)
        context.update({"peripheral": peripheral, "attrs": attrs})

        await self.push_template_message(event, context)
