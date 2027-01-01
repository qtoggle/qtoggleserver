import abc
import dataclasses
import logging
import time

from typing import Any

from qtoggleserver import peripherals
from qtoggleserver.core import attrdefs as core_attrdefs
from qtoggleserver.core import events as core_events
from qtoggleserver.core import expressions as core_expressions
from qtoggleserver.core import main as core_main
from qtoggleserver.core import ports as core_ports
from qtoggleserver.core.expressions import EvalContext
from qtoggleserver.core.expressions import exceptions as expression_exceptions
from qtoggleserver.core.expressions.exceptions import ExpressionEvalException
from qtoggleserver.core.references import Renames
from qtoggleserver.core.typing import Attribute, Attributes, GenericJSONDict, NullablePortValue
from qtoggleserver.peripherals import Peripheral
from qtoggleserver.peripherals import events as peripherals_events
from qtoggleserver.slaves import devices as slaves_devices
from qtoggleserver.slaves import events as slaves_events
from qtoggleserver.utils import expressions as expressions_utils
from qtoggleserver.utils import json as json_utils


EVENT_TYPE_CHOICES = [
    {"value": core_events.ValueChange.TYPE, "display_name": "Port Value Change"},
    {"value": core_events.PortUpdate.TYPE, "display_name": "Port Update"},
    {"value": core_events.PortAdd.TYPE, "display_name": "Port Add"},
    {"value": core_events.PortRemove.TYPE, "display_name": "Port Remove"},
    {"value": core_events.PortRename.TYPE, "display_name": "Port Rename"},
    {"value": core_events.DeviceUpdate.TYPE, "display_name": "Device Update"},
    {"value": core_events.FullUpdate.TYPE, "display_name": "Full Update"},
    {"value": slaves_events.SlaveDeviceUpdate.TYPE, "display_name": "Slave Device Update"},
    {"value": slaves_events.SlaveDeviceAdd.TYPE, "display_name": "Slave Device Add"},
    {"value": slaves_events.SlaveDeviceRemove.TYPE, "display_name": "Slave Device Remove"},
    {"value": peripherals_events.PeripheralUpdate.TYPE, "display_name": "Peripheral Update"},
    {"value": peripherals_events.PeripheralAdd.TYPE, "display_name": "Peripheral Add"},
    {"value": peripherals_events.PeripheralRemove.TYPE, "display_name": "Peripheral Remove"},
]

# The events that each part of the filter is about
_EVENT_CLASSES = {
    "port": (core_events.PortEvent, core_events.PortRename),
    "device": core_events.DeviceEvent,
    "slave": slaves_events.SlaveDeviceEvent,
    "peripheral": peripherals_events.PeripheralEvent,
}


def _one_or_more(attrdef: dict[str, Any], **fields) -> dict[str, Any]:
    """Return the attrdef of a value, or of a list of accepted ones. Values that may be of more types give a flat union,
    whose types are easier to pick from."""

    several = {"type": "list", "items": attrdef, "min": 1, "display_name": "Several"}
    if attrdef["type"] == "union":
        return attrdef | {"variants": [*attrdef["variants"], several]} | fields

    return {"type": "union", "variants": [attrdef | {"display_name": "One"}, several]} | fields


def _transition(value_attrdef: dict[str, Any], **fields) -> dict[str, Any]:
    return {
        "type": "object",
        "properties": {
            "from": value_attrdef | {"display_name": "From", "description": "The old value. Leave it out for any."},
            "to": value_attrdef | {"display_name": "To", "description": "The new value. Leave it out for any."},
        },
    } | fields


# Null stands for an unavailable value or for a missing attribute
_PORT_VALUE = {"type": "union", "variants": [{"type": "boolean"}, {"type": "number"}], "nullable": True}
_ATTR_VALUE = {
    "type": "union",
    "variants": [{"type": "boolean"}, {"type": "number"}, {"type": "string"}],
    "nullable": True,
}


def _attrs(**keys) -> dict[str, dict[str, Any]]:
    return {
        "attrs": {
            "type": "object",
            "keys": {"type": "string"} | keys,
            "values": _one_or_more(_ATTR_VALUE),
            "display_name": "Attributes",
            "description": "The accepted values of attributes, by name. None is for a missing one.",
        },
        "has_attrs": {
            "type": "list",
            "items": {"type": "string", "min": 1},
            "display_name": "Existing Attributes",
            "description": "The names of attributes that must exist, whatever their values.",
        },
        "attr_transitions": {
            "type": "object",
            "values": _transition(_ATTR_VALUE),
            "display_name": "Attribute Transitions",
            "description": "Attributes that must have changed, by name.",
        },
    }


FILTER_ATTRDEF = {
    "type": "object",
    "display_name": "Filter",
    "description": "The events to handle. They must meet all the conditions; without any, all events are handled.",
    "properties": {
        "type": _one_or_more({"type": "string", "choices": EVENT_TYPE_CHOICES}, display_name="Event Types"),
        "expression": {
            "type": "string",
            "display_name": "Expression",
            "description": "An expression that must be true when the event is handled.",
        },
        "port": {
            "type": "object",
            "display_name": "Port",
            "description": "Handle only events about ports.",
            "properties": {
                "id": _one_or_more({"type": "string", "min": 1}, display_name="Port ID"),
                "value": _one_or_more(
                    _PORT_VALUE,
                    display_name="Value",
                    description="The accepted values. None is for an unavailable one.",
                ),
                "value_expression": {
                    "type": "string",
                    "display_name": "Value Expression",
                    "description": "An expression that must give the value of the port.",
                },
                "value_transition": _transition(
                    _PORT_VALUE,
                    display_name="Value Transition",
                    description="The change that the value must have gone through.",
                ),
                **_attrs(exclude=["id"]),
            },
        },
        "device": {
            "type": "object",
            "display_name": "Device",
            "description": "Handle only events about this device.",
            "properties": _attrs(),
        },
        "slave": {
            "type": "object",
            "display_name": "Slave Device",
            "description": "Handle only events about slave devices.",
            "properties": {
                "name": _one_or_more({"type": "string", "min": 1}, display_name="Name"),
                **_attrs(exclude=["name"]),
            },
        },
        "peripheral": {
            "type": "object",
            "display_name": "Peripheral",
            "description": "Handle only events about peripherals.",
            "properties": {
                "id": _one_or_more({"type": "string", "min": 1}, display_name="Peripheral ID"),
                **_attrs(exclude=["id"]),
            },
        },
    },
}

_FILTER_SCHEMA = core_attrdefs.to_schema(FILTER_ATTRDEF)

logger = logging.getLogger(__package__)


def _drop_password_hashes(attrs: Attributes) -> Attributes:
    # They must not reach filters, hooks or templates, which may publish them. Sensitive attributes are already hidden.
    return {n: v for n, v in attrs.items() if not n.endswith("_password_hash")}


def _is_accepted(accepted: Attribute | list[Attribute], value: Attribute) -> bool:
    return value in accepted if isinstance(accepted, list) else value == accepted


def _is_transition(transition: dict[str, Attribute], old_value: Attribute, new_value: Attribute) -> bool:
    return (
        old_value != new_value
        and transition.get("from", old_value) == old_value
        and transition.get("to", new_value) == new_value
    )


@dataclasses.dataclass
class _HandledEvent:
    event: core_events.Event
    attrs: Attributes = dataclasses.field(default_factory=dict)
    eval_context: EvalContext | None = None
    is_fake: bool = False


class FilterEventHandler(core_events.Handler, metaclass=abc.ABCMeta):
    PARAMS = {"filter": FILTER_ATTRDEF}

    logger = logger

    def __init__(self, *, filter: dict | None = None, **kwargs) -> None:
        self._filter: dict = filter or {}

        self._filter_event_types: set[str] | None = None
        self._filter_event_classes: list[type[core_events.Event] | tuple[type[core_events.Event], ...]] = []
        self._filter_attrs: dict[str, dict[str, Attribute | list[Attribute]]] = {}
        self._filter_expression: core_expressions.Expression | None = None
        self._filter_port_value_expression: core_expressions.Expression | None = None

        # Maintain an internal "last" state for all objects, so we can detect changes in attributes
        self._device_attrs: Attributes = {}
        self._port_attrs: dict[str, Attributes] = {}
        self._slave_attrs: dict[str, Attributes] = {}
        self._peripheral_attrs: dict[str, tuple[Peripheral, Attributes]] = {}

        # The event being handled, with what the filter and the hooks share about it
        self._handled_event: _HandledEvent | None = None

        super().__init__(**kwargs)

        # Prepared here, so that a broken filter fails the handler once at load time, rather than every event
        self._prepare_filter()

    @classmethod
    def replace_references(cls, params: dict[str, Any], renames: Renames) -> dict[str, Any]:
        params = super().replace_references(params, renames)
        if not params.get("filter"):
            return params

        def replace_in_expression(part: dict[str, Any], name: str) -> dict[str, Any]:
            if not part.get(name):
                return part
            return part | {name: core_expressions.replace_references(part[name], renames, core_expressions.Role.FILTER)}

        def replace_names(part: dict[str, Any], name: str, new_names: dict[str, str]) -> dict[str, Any]:
            if not (names := part.get(name)):
                return part
            several = isinstance(names, list)
            return part | {name: [new_names.get(n, n) for n in names] if several else new_names.get(names, names)}

        filter_ = replace_in_expression(params["filter"], "expression")
        if port := filter_.get("port"):
            port = replace_in_expression(port, "value_expression")
            filter_ = filter_ | {"port": replace_names(port, "id", renames.port_ids)}
        if slave := filter_.get("slave"):
            filter_ = filter_ | {"slave": replace_names(slave, "name", renames.slave_names)}
        if peripheral := filter_.get("peripheral"):
            filter_ = filter_ | {"peripheral": replace_names(peripheral, "id", renames.peripheral_ids)}

        return params | {"filter": filter_}

    def _prepare_filter(self) -> None:
        error = json_utils.find_schema_error(self._filter, _FILTER_SCHEMA)
        if error:
            reason, name = error
            raise ValueError(f"{reason} filter field {name}" if name else "invalid filter")

        if "type" in self._filter:
            types = self._filter["type"]
            self._filter_event_types = set(types if isinstance(types, list) else [types])

        for part_name, event_class in _EVENT_CLASSES.items():
            if part_name in self._filter:
                part = self._filter[part_name]
                self._filter_event_classes.append(event_class)
                # The ids and the slave's name are also among the attrs of their events
                own = {n: part[n] for n in ("id", "name") if n in part}
                self._filter_attrs[part_name] = part.get("attrs", {}) | own

        self._filter_expression = self._parse_expression(self._filter.get("expression"))
        self._filter_port_value_expression = self._parse_expression(
            self._filter.get("port", {}).get("value_expression")
        )

        self.debug("filter prepared")

    async def prepare(self) -> None:
        """Learn the current attributes, so that the first event about something tells what has changed."""

        events = [
            *(core_events.PortAdd(port) for port in core_ports.get_all()),
            *(slaves_events.SlaveDeviceAdd(slave) for slave in slaves_devices.get_all()),
            *(peripherals_events.PeripheralAdd(p) for p in peripherals.get_all()),
        ]
        if core_main.is_ready():  # handlers are loaded before the device
            events.append(core_events.DeviceUpdate())

        for event in events:
            await event.init_params()
            await self._update_from_event(event)

    def _parse_expression(self, sexpression: str | None) -> core_expressions.Expression | None:
        if sexpression is None:
            return None

        try:
            return core_expressions.parse(self_port_id=None, sexpression=sexpression, role=core_expressions.Role.FILTER)
        except expression_exceptions.ExpressionParseError as e:
            self.error('failed to parse filter expression "%s": %s', sexpression, e)
            raise

    @staticmethod
    def _make_changed_added_removed(
        old_attrs: Attributes, new_attrs: Attributes
    ) -> tuple[dict[str, tuple[Attribute, Attribute]], Attributes, Attributes]:
        changed_attrs = {}
        added_attrs = {}
        removed_attrs = {}

        all_attr_names = set(old_attrs) | set(new_attrs)
        for n in all_attr_names:
            old_v = old_attrs.get(n)
            new_v = new_attrs.get(n)
            if old_v == new_v:
                continue

            if old_v is None:
                if new_v is not None:
                    added_attrs[n] = new_v
            elif new_v is None:
                removed_attrs[n] = old_v
            else:
                changed_attrs[n] = (old_v, new_v)

        return changed_attrs, added_attrs, removed_attrs

    @staticmethod
    def _get_value_pair(event: core_events.PortEvent) -> tuple[NullablePortValue, NullablePortValue]:
        # Only value changes carry an old and a new value. Removals carry none, but removed ports are no longer read,
        # so their last read value stands in for it.
        if isinstance(event, core_events.ValueChange):
            return event.old_value, event.new_value
        if isinstance(event, (core_events.PortAdd, core_events.PortUpdate)):
            value = event.get_params().get("value")
        else:
            value = event.get_port().get_last_read_value()

        return value, value

    async def _update_from_event(
        self, event: core_events.Event
    ) -> tuple[
        tuple[NullablePortValue, NullablePortValue],
        Attributes,
        Attributes,
        dict[str, tuple[Attribute, Attribute]],
        Attributes,
        Attributes,
    ]:
        value_pair = (None, None)
        old_attrs = {}
        new_attrs = {}
        changed_attrs = {}
        added_attrs = {}
        removed_attrs = {}

        # Events are handled some time after they're triggered, when things may have changed again, so use the attrs
        # and values that events carry (copied, as they're shared with other handlers), where they carry any
        if isinstance(event, core_events.PortEvent):
            port = event.get_port()

            value_pair = self._get_value_pair(event)
            old_attrs = self._port_attrs.get(port.get_id(), {})
            if isinstance(event, (core_events.PortAdd, core_events.PortUpdate)):
                new_attrs = dict(event.get_params())
                new_attrs.pop("value", None)
                new_attrs.pop("definitions", None)
                changed_attrs, added_attrs, removed_attrs = self._make_changed_added_removed(old_attrs, new_attrs)
                self._port_attrs[port.get_id()] = new_attrs
            elif isinstance(event, core_events.PortRemove):
                removed_attrs = self._port_attrs.pop(port.get_id(), {})
                new_attrs = old_attrs = dict(old_attrs) or await port.get_attrs()
            elif isinstance(event, core_events.ValueChange):
                # Value changes carry no attrs, so use the ones from the last port add or update, falling back to the
                # current ones for a port the handler has seen neither for; either way, no attr has changed
                new_attrs = old_attrs = dict(old_attrs) or await port.get_attrs()

        elif isinstance(event, core_events.PortRename):
            # The next event must be compared with what was known before the rename. If that's nothing, the rename has
            # restarted the handler, because its filter mentions the port.
            old_id, new_id = event.get_id(), event.get_new_id()
            port = self._get_renamed_port(event)
            attrs = self._port_attrs.pop(old_id, None)
            if attrs is None and port:
                attrs = await port.get_attrs()
            if attrs is not None:
                self._port_attrs.setdefault(new_id, attrs | {"id": new_id})
            if port:
                value_pair = (port.get_last_read_value(),) * 2
            new_attrs = (attrs or {}) | {"id": new_id}
            old_attrs = new_attrs | {"id": old_id}
            changed_attrs = {"id": (old_id, new_id)}

        elif isinstance(event, core_events.DeviceEvent):
            if isinstance(event, core_events.DeviceUpdate):
                new_attrs = _drop_password_hashes(event.get_params())
            else:
                new_attrs = _drop_password_hashes(await event.get_attrs())

            old_attrs = self._device_attrs
            changed_attrs, added_attrs, removed_attrs = self._make_changed_added_removed(old_attrs, new_attrs)
            self._device_attrs = new_attrs

        elif isinstance(event, slaves_events.SlaveDeviceEvent):
            slave = event.get_slave()

            old_attrs = self._slave_attrs.get(slave.get_name(), {})
            if isinstance(event, (slaves_events.SlaveDeviceAdd, slaves_events.SlaveDeviceUpdate)):
                slave_json = {n: v for n, v in event.get_params().items() if n != "old_name"}
            else:
                slave_json = slave.to_json()

            # Merge the slave's own attrs into the properties the master keeps about it, so filters can use both
            new_attrs = _drop_password_hashes(dict(slave_json, **slave_json.pop("attrs", {})))

            if isinstance(event, (slaves_events.SlaveDeviceAdd, slaves_events.SlaveDeviceUpdate)):
                changed_attrs, added_attrs, removed_attrs = self._make_changed_added_removed(old_attrs, new_attrs)
                self._slave_attrs[slave.get_name()] = new_attrs
            elif isinstance(event, slaves_events.SlaveDeviceRemove):
                removed_attrs = self._slave_attrs.pop(slave.get_name(), {})

        elif isinstance(event, peripherals_events.PeripheralEvent):
            peripheral = event.get_peripheral()
            id_ = peripheral.get_id()

            old_peripheral, old_attrs = self._peripheral_attrs.get(id_, (peripheral, {}))
            if isinstance(event, (peripherals_events.PeripheralAdd, peripherals_events.PeripheralUpdate)):
                new_attrs = self._get_peripheral_attrs(event.get_params())
                if old_peripheral is not peripheral and not self.is_event_fake():
                    # Changing its settings starts it over, so being offline at first doesn't mean it went offline
                    old_attrs = old_attrs | {"online": new_attrs["online"]}
                changed_attrs, added_attrs, removed_attrs = self._make_changed_added_removed(old_attrs, new_attrs)
                self._peripheral_attrs[id_] = (peripheral, new_attrs)
            elif isinstance(event, peripherals_events.PeripheralRemove):
                self._peripheral_attrs.pop(id_, None)
                removed_attrs = old_attrs
                new_attrs = old_attrs = dict(old_attrs) or self._get_peripheral_attrs(peripheral.to_json())

        return value_pair, old_attrs, new_attrs, changed_attrs, added_attrs, removed_attrs

    def _get_renamed_port(self, event: core_events.PortRename) -> core_ports.BasePort | None:
        """Return `None` if the port isn't loaded."""

        # A fake event leaves the port as it is
        return core_ports.get(event.get_id() if self.is_event_fake() else event.get_new_id())

    @staticmethod
    def _get_peripheral_attrs(peripheral_json: GenericJSONDict) -> Attributes:
        # The params may hold secrets that their driver doesn't mark as such, and `old_id` is only about the event
        return {n: v for n, v in peripheral_json.items() if n not in ("params", "old_id")}

    @staticmethod
    async def _build_eval_context(event: core_events.Event, attrs: Attributes | None = None) -> EvalContext:
        # The same values that port expressions see, rather than the ones tracked from events
        context = await expressions_utils.build_context(int(time.time() * 1000))
        context.device_attrs = _drop_password_hashes(context.device_attrs)

        if isinstance(event, core_events.PortEvent):
            port = event.get_port()
            port_id = port.get_id()

            # The read and attrs behind a port event may have been replaced by newer ones by now
            context.port_read_values[port_id] = FilterEventHandler._get_value_pair(event)[1]
            if attrs is not None:
                context.port_attrs[port_id] = attrs

            # A removed port is no longer part of the device, but its removal is still about it
            context.port_values.setdefault(port_id, port.get_last_value())
            context.port_written_values.setdefault(port_id, port.get_last_written_value())

        return context

    async def get_eval_context(self, event: core_events.Event) -> EvalContext:
        """Return the expression context for an event, the same one throughout its handling."""

        handled = self._handled_event
        if handled is None or handled.event is not event:
            return await self._build_eval_context(event)

        if handled.eval_context is None:
            handled.eval_context = await self._build_eval_context(event, handled.attrs)

        return handled.eval_context

    def _accepts_attrs(self, part_name: str, old_attrs: Attributes, new_attrs: Attributes) -> bool:
        part = self._filter.get(part_name, {})
        attrs = self._filter_attrs.get(part_name, {})
        transitions = part.get("attr_transitions", {})

        return (
            all(new_attrs.get(n) is not None for n in part.get("has_attrs", []))
            and all(_is_accepted(accepted, new_attrs.get(n)) for n, accepted in attrs.items())
            and all(
                _is_transition(transition, old_attrs.get(n), new_attrs.get(n)) for n, transition in transitions.items()
            )
        )

    async def accepts_device(self, event: core_events.Event, old_attrs: Attributes, new_attrs: Attributes) -> bool:
        return self._accepts_attrs("device", old_attrs, new_attrs)

    async def accepts_port_value(
        self, event: core_events.Event, value_pair: tuple[NullablePortValue, NullablePortValue]
    ) -> bool:
        port_filter = self._filter.get("port", {})
        new_value = value_pair[1]

        if "value_transition" in port_filter and not _is_transition(port_filter["value_transition"], *value_pair):
            return False

        if "value" in port_filter and not _is_accepted(port_filter["value"], new_value):
            return False

        if self._filter_port_value_expression:
            eval_context = await self.get_eval_context(event)
            try:
                return new_value == await self._filter_port_value_expression.eval(context=eval_context)
            except ExpressionEvalException as e:
                self.warning('Expression evaluation failed for "%s": %s', self._filter_port_value_expression, e)
                return False

        return True

    async def accepts_port(
        self,
        event: core_events.Event,
        value_pair: tuple[NullablePortValue, NullablePortValue],
        old_attrs: Attributes,
        new_attrs: Attributes,
    ) -> bool:
        if not await self.accepts_port_value(event, value_pair):
            return False

        return self._accepts_attrs("port", old_attrs, new_attrs)

    async def accepts_slave(self, event: core_events.Event, old_attrs: Attributes, new_attrs: Attributes) -> bool:
        return self._accepts_attrs("slave", old_attrs, new_attrs)

    async def accepts_peripheral(self, event: core_events.Event, old_attrs: Attributes, new_attrs: Attributes) -> bool:
        return self._accepts_attrs("peripheral", old_attrs, new_attrs)

    async def accepts(
        self,
        event: core_events.Event,
        value_pair: tuple[NullablePortValue, NullablePortValue],
        old_attrs: Attributes,
        new_attrs: Attributes,
        changed_attrs: dict[str, tuple[Attribute, Attribute]],
        added_attrs: Attributes,
        removed_attrs: Attributes,
    ) -> bool:
        if self._filter_event_types is not None and event.get_type() not in self._filter_event_types:
            return False

        if not all(isinstance(event, cls) for cls in self._filter_event_classes):
            return False

        if isinstance(event, core_events.DeviceEvent):
            accepted = await self.accepts_device(event, old_attrs, new_attrs)
        elif isinstance(event, _EVENT_CLASSES["port"]):
            accepted = await self.accepts_port(event, value_pair, old_attrs, new_attrs)
        elif isinstance(event, slaves_events.SlaveDeviceEvent):
            accepted = await self.accepts_slave(event, old_attrs, new_attrs)
        elif isinstance(event, peripherals_events.PeripheralEvent):
            accepted = await self.accepts_peripheral(event, old_attrs, new_attrs)
        else:
            accepted = True

        if not accepted:
            return False

        if self._filter_expression:
            eval_context = await self.get_eval_context(event)
            try:
                if not await self._filter_expression.eval(context=eval_context):
                    return False
            except ExpressionEvalException as e:
                self.warning('Expression evaluation failed for "%s": %s', self._filter_expression, e)
                return False

        return True

    async def process_event(self, event: core_events.Event) -> None:
        # Share one expression context between the filter and the hooks, so they all see the same values
        self._handled_event = _HandledEvent(event)
        try:
            await self._process_event(event)
        finally:
            self._handled_event = None

    async def process_fake_event(self, event: core_events.Event) -> None:
        """Pass an event to the hooks, whatever the filter says."""

        # The next real event must be compared with what was real before it
        known = self._device_attrs, dict(self._port_attrs), dict(self._slave_attrs), dict(self._peripheral_attrs)
        self._handled_event = _HandledEvent(event, is_fake=True)
        try:
            value_pair, old_attrs, new_attrs, *changes = await self._update_from_event(event)
            self._handled_event.attrs = new_attrs

            if isinstance(event, core_events.PortEvent) and "value" in event.get_params():
                # The port still has its actual value
                eval_context = await self.get_eval_context(event)
                eval_context.port_values[event.get_port().get_id()] = value_pair[1]

            await self.on_event(event)
            await self._call_hook(event, value_pair, old_attrs, new_attrs, *changes)
        finally:
            self._handled_event = None
            self._device_attrs, self._port_attrs, self._slave_attrs, self._peripheral_attrs = known

    def is_event_fake(self) -> bool:
        """Tell whether the event being handled is a fake one."""

        return self._handled_event is not None and self._handled_event.is_fake

    async def _process_event(self, event: core_events.Event) -> None:
        (value_pair, old_attrs, new_attrs, changed_attrs, added_attrs, removed_attrs) = await self._update_from_event(
            event
        )
        self._handled_event.attrs = new_attrs

        accepted = await self.accepts(
            event, value_pair, old_attrs, new_attrs, changed_attrs, added_attrs, removed_attrs
        )

        if not accepted:
            return

        self.debug("handling event %s", event)

        try:
            await self.on_event(event)
        except Exception as e:
            self.error("failed to handle event %s: %s", event, e, exc_info=True)

        try:
            await self._call_hook(event, value_pair, old_attrs, new_attrs, changed_attrs, added_attrs, removed_attrs)
        except Exception as e:
            self.error("failed to handle event %s: %s", event, e, exc_info=True)

    async def _call_hook(
        self,
        event: core_events.Event,
        value_pair: tuple[NullablePortValue, NullablePortValue],
        old_attrs: Attributes,
        new_attrs: Attributes,
        changed_attrs: dict[str, tuple[Attribute, Attribute]],
        added_attrs: Attributes,
        removed_attrs: Attributes,
    ) -> None:
        if isinstance(event, core_events.ValueChange):
            old_value, new_value = value_pair
            await self.on_value_change(event, event.get_port(), old_value, new_value, new_attrs)
        elif isinstance(event, core_events.PortUpdate):
            await self.on_port_update(
                event,
                event.get_port(),
                value_pair[1],
                old_attrs,
                new_attrs,
                changed_attrs,
                added_attrs,
                removed_attrs,
            )
        elif isinstance(event, core_events.PortAdd):
            await self.on_port_add(event, event.get_port(), value_pair[1], new_attrs)
        elif isinstance(event, core_events.PortRemove):
            await self.on_port_remove(event, event.get_port(), value_pair[1], new_attrs)
        elif isinstance(event, core_events.PortRename):
            port = self._get_renamed_port(event)
            await self.on_port_rename(event, port, event.get_id(), event.get_new_id(), new_attrs)
        elif isinstance(event, core_events.DeviceUpdate):
            await self.on_device_update(event, old_attrs, new_attrs, changed_attrs, added_attrs, removed_attrs)
        elif isinstance(event, core_events.FullUpdate):
            await self.on_full_update(event)
        elif isinstance(event, slaves_events.SlaveDeviceUpdate):
            await self.on_slave_device_update(
                event, event.get_slave(), old_attrs, new_attrs, changed_attrs, added_attrs, removed_attrs
            )
        elif isinstance(event, slaves_events.SlaveDeviceAdd):
            await self.on_slave_device_add(event, event.get_slave(), new_attrs)
        elif isinstance(event, slaves_events.SlaveDeviceRemove):
            await self.on_slave_device_remove(event, event.get_slave(), new_attrs)
        elif isinstance(event, peripherals_events.PeripheralUpdate):
            await self.on_peripheral_update(
                event, event.get_peripheral(), old_attrs, new_attrs, changed_attrs, added_attrs, removed_attrs
            )
        elif isinstance(event, peripherals_events.PeripheralAdd):
            await self.on_peripheral_add(event, event.get_peripheral(), new_attrs)
        elif isinstance(event, peripherals_events.PeripheralRemove):
            await self.on_peripheral_remove(event, event.get_peripheral(), new_attrs)

    async def on_event(self, event: core_events.Event) -> None:
        pass

    async def on_value_change(
        self,
        event: core_events.Event,
        port: core_ports.BasePort,
        old_value: NullablePortValue,
        new_value: NullablePortValue,
        attrs: Attributes,
    ) -> None:
        pass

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
        pass

    async def on_port_add(
        self, event: core_events.Event, port: core_ports.BasePort, value: NullablePortValue, attrs: Attributes
    ) -> None:
        pass

    async def on_port_remove(
        self, event: core_events.Event, port: core_ports.BasePort, value: NullablePortValue, attrs: Attributes
    ) -> None:
        pass

    async def on_port_rename(
        self, event: core_events.Event, port: core_ports.BasePort | None, old_id: str, new_id: str, attrs: Attributes
    ) -> None:
        """`port` is `None` if it isn't loaded, such as when its peripheral is disabled."""

    async def on_device_update(
        self,
        event: core_events.Event,
        old_attrs: Attributes,
        new_attrs: Attributes,
        changed_attrs: dict[str, tuple[Attribute, Attribute]],
        added_attrs: Attributes,
        removed_attrs: Attributes,
    ) -> None:
        pass

    async def on_full_update(self, event: core_events.Event) -> None:
        pass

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
        pass

    async def on_slave_device_add(
        self, event: core_events.Event, slave: slaves_devices.Slave, attrs: Attributes
    ) -> None:
        pass

    async def on_slave_device_remove(
        self, event: core_events.Event, slave: slaves_devices.Slave, attrs: Attributes
    ) -> None:
        pass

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
        pass

    async def on_peripheral_add(self, event: core_events.Event, peripheral: Peripheral, attrs: Attributes) -> None:
        pass

    async def on_peripheral_remove(self, event: core_events.Event, peripheral: Peripheral, attrs: Attributes) -> None:
        pass
