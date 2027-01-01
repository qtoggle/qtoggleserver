"""Creates fake events out of their type and params, to test event handlers with."""

import copy

from collections.abc import Callable
from typing import Any

from qtoggleserver import peripherals
from qtoggleserver.core import events as core_events
from qtoggleserver.core import ports as core_ports
from qtoggleserver.core.typing import Attribute, GenericJSONDict, NullablePortValue
from qtoggleserver.peripherals import events as peripherals_events
from qtoggleserver.slaves import devices as slaves_devices
from qtoggleserver.slaves import events as slaves_events


class FakeEventError(Exception):
    def __init__(self, field: str) -> None:
        self.field: str = field

        super().__init__(f"invalid {field} of fake event")


def make(type_: str, params: GenericJSONDict) -> core_events.Event:
    """Create an event that carries exactly the given params. What it is about must exist, and stays as it is."""

    try:
        event_class, make_args = _EVENTS[type_]
    except KeyError:
        raise FakeEventError("type") from None

    event = event_class(**make_args(params))
    event._params = params  # instead of `init_params()`, which would give the actual ones

    return event


def _make_stand_in(subject: Any, params: GenericJSONDict, **methods: Callable) -> Any:
    """Return a copy of what an event is about, which answers handlers and templates with the params of the event."""

    stand_in = copy.copy(subject)
    for name in ("enabled", "online"):
        if name in params:
            methods[f"is_{name}"] = lambda value=params[name]: value
    for name, method in methods.items():
        setattr(stand_in, name, method)

    return stand_in


def _make_port_args(params: GenericJSONDict) -> dict[str, Any]:
    port = core_ports.get(params.get("id"))
    if port is None:
        raise FakeEventError("params.id")

    async def get_attr(name: str) -> Attribute | None:
        return params[name] if name in params else await port.get_attr(name)

    methods = {"get_attr": get_attr}
    if "value" in params:
        value = _get_port_value(port, params, "value")
        methods["get_last_value"] = methods["get_last_read_value"] = lambda: value

    return {"port": _make_stand_in(port, params, **methods)}


def _make_port_remove_args(params: GenericJSONDict) -> dict[str, Any]:
    return _make_port_args(params) | {"permanent": bool(params.get("permanent"))}


def _make_port_rename_args(params: GenericJSONDict) -> dict[str, Any]:
    id_, new_id = params.get("id"), params.get("new_id")
    if core_ports.get(id_) is None:
        raise FakeEventError("params.id")
    if not isinstance(new_id, str) or not new_id:
        raise FakeEventError("params.new_id")

    return {"id_": id_, "new_id": new_id}


def _make_value_change_args(params: GenericJSONDict) -> dict[str, Any]:
    args = _make_port_args(params)

    return args | {
        "old_value": _get_port_value(args["port"], params, "old_value"),
        "new_value": _get_port_value(args["port"], params, "value"),
    }


def _get_port_value(port: core_ports.BasePort, params: GenericJSONDict, name: str) -> NullablePortValue:
    value = params.get(name)
    if value is None:
        return None

    is_boolean = port.get_type() == core_ports.TYPE_BOOLEAN
    if not isinstance(value, (int, float)) or isinstance(value, bool) != is_boolean:
        raise FakeEventError(f"params.{name}")

    return port.adapt_value_type(value)


def _make_device_args(params: GenericJSONDict) -> dict[str, Any]:
    return {}


def _make_slave_args(params: GenericJSONDict) -> dict[str, Any]:
    slave = slaves_devices.get(params.get("name"))
    if slave is None:
        raise FakeEventError("params.name")

    methods = {}
    if "attrs" in params:
        methods["get_pretty_name"] = lambda: params["attrs"].get("display_name") or slave.get_name()

    return {"slave": _make_stand_in(slave, params, **methods)}


def _make_peripheral_args(params: GenericJSONDict) -> dict[str, Any]:
    peripheral = peripherals.get(params.get("id"))
    if peripheral is None:
        raise FakeEventError("params.id")

    methods = {}
    if "display_name" in params:
        methods["get_pretty_name"] = lambda: params["display_name"] or peripheral.get_id()

    return {"peripheral": _make_stand_in(peripheral, params, **methods)}


# The class of each type of event, and what gives the arguments of its constructor
_EVENTS: dict[str, tuple[type[core_events.Event], Callable[[GenericJSONDict], dict[str, Any]]]] = {
    cls.TYPE: (cls, make_args)
    for cls, make_args in (
        (core_events.ValueChange, _make_value_change_args),
        (core_events.PortUpdate, _make_port_args),
        (core_events.PortAdd, _make_port_args),
        (core_events.PortRemove, _make_port_remove_args),
        (core_events.PortRename, _make_port_rename_args),
        (core_events.DeviceUpdate, _make_device_args),
        (core_events.FullUpdate, _make_device_args),
        (slaves_events.SlaveDeviceUpdate, _make_slave_args),
        (slaves_events.SlaveDeviceAdd, _make_slave_args),
        (slaves_events.SlaveDeviceRemove, _make_slave_args),
        (peripherals_events.PeripheralUpdate, _make_peripheral_args),
        (peripherals_events.PeripheralAdd, _make_peripheral_args),
        (peripherals_events.PeripheralRemove, _make_peripheral_args),
    )
}
