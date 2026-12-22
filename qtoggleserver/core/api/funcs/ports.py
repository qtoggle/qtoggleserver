import asyncio
import inspect
import math
import time

from collections.abc import Callable
from typing import Any, cast

from qtoggleserver import slaves
from qtoggleserver.conf import settings
from qtoggleserver.core import api as core_api
from qtoggleserver.core import attrdefs as core_attrdefs
from qtoggleserver.core import events as core_events
from qtoggleserver.core import history as core_history
from qtoggleserver.core import main as core_main
from qtoggleserver.core import ports as core_ports
from qtoggleserver.core import vports as core_vports
from qtoggleserver.core.api import schema as core_api_schema
from qtoggleserver.core.typing import (
    Attribute,
    Attributes,
    GenericJSONDict,
    GenericJSONList,
    NullablePortValue,
    PortValue,
)
from qtoggleserver.slaves import devices as slaves_devices
from qtoggleserver.slaves import ports as slaves_ports
from qtoggleserver.utils import json as json_utils


MAX_VALUE_TIMEOUT = 3600  # seconds


async def add_virtual_port(attrs: GenericJSONDict) -> core_ports.BasePort:
    id_ = attrs["id"]
    type_ = attrs["type"]
    min_ = attrs.get("min")
    max_ = attrs.get("max")
    integer = attrs.get("integer")
    step = attrs.get("step")
    choices = attrs.get("choices")

    core_api.logger.debug('adding port "%s"', id_)

    if core_ports.get(id_):
        raise core_api.APIError(400, "duplicate-port")

    # The `<slave name>.` id prefix is reserved for that slave's ports
    if slaves_devices.get_port_owner(id_):
        raise core_api.APIError(400, "duplicate-port")

    if len(core_vports.all_port_args()) >= settings.core.virtual_ports:
        raise core_api.APIError(400, "too-many-ports")

    await core_vports.add(id_, type_, min_, max_, integer, step, choices)
    port = await core_ports.load_one(
        "qtoggleserver.core.vports.VirtualPort",
        {"id_": id_, "type_": type_, "min_": min_, "max_": max_, "integer": integer, "step": step, "choices": choices},
        trigger_add=False,  # will trigger add event manually, later, after we've enabled the port
    )

    # A virtual port is enabled by default
    await port.enable()
    await port.save()
    await port.trigger_add()

    return port


def _is_on_step(value: float, min_: float | None, step: float | None) -> bool:
    """Tell if `value` is a whole number of steps above `min_`. Float modulo can't do this: `0.3 % 0.1` is `0.0999…`."""

    if None in (step, min_) or step == 0:
        return True

    steps = (value - min_) / step
    return math.isclose(steps, round(steps), rel_tol=1e-9, abs_tol=1e-9)


async def _is_valid_value(port: core_ports.BasePort, value: Any) -> bool:
    try:
        core_api_schema.validate(value, await port.get_value_schema())
    except core_api.APIError:
        return False

    return _is_on_step(value, await port.get_attr("min"), await port.get_attr("step"))


async def set_port_attrs(port: core_ports.BasePort, attrs: GenericJSONDict, ignore_extra_attrs: bool) -> None:
    non_modifiable_attrs = await port.get_non_modifiable_attrs()

    def unexpected_field_code(field: str) -> str:
        if field in non_modifiable_attrs:
            return "attribute-not-modifiable"
        else:
            return "no-such-attribute"

    schema = await port.get_schema()
    attrdefs = await port.get_attrdefs()
    if ignore_extra_attrs:  # restoring a backup
        attrs = core_attrdefs.drop_hidden(attrdefs, attrs)
        schema = dict(schema)
        schema["additionalProperties"] = True  # ignore non-existent and non-modifiable attributes

    core_api_schema.validate(
        attrs, schema, unexpected_field_code=unexpected_field_code, unexpected_field_name="attribute"
    )

    # Step validation
    for name, value in attrs.items():
        attrdef = attrdefs.get(name)
        if attrdef is None:
            continue

        step = attrdef.get("step")
        min_ = attrdef.get("min")
        if not _is_on_step(value, min_, step):
            raise core_api.APIError(400, "invalid-field", field=name)

    errors_by_name = {}

    async def set_attr(attr_name: str, attr_value: Attribute) -> None:
        shown_value = core_attrdefs.hide_sensitive(attrdefs, {attr_name: attr_value})[attr_name]
        core_api.logger.debug("setting attribute %s = %s on %s", attr_name, json_utils.dumps(shown_value), port)

        try:
            await port.set_attr(attr_name, attr_value)
        except Exception as e1:
            errors_by_name[attr_name] = e1

    _none = {}
    value = attrs.pop("value", _none)

    if attrs:
        await asyncio.wait([asyncio.create_task(set_attr(n, v)) for n, v in attrs.items()])

    if errors_by_name:
        name, error = next(iter(errors_by_name.items()))

        if isinstance(error, core_api.APIError):
            raise error
        elif isinstance(error, core_ports.InvalidAttributeValue):
            raise core_api.APIError(400, "invalid-field", field=name, details=error.details)
        elif isinstance(error, core_ports.PortTimeout):
            raise core_api.APIError(500, "port-timeout")
        elif isinstance(error, core_ports.PortError):
            raise core_api.APIError(500, "port-error", code=str(error))
        else:
            # Transform any unhandled exception into APIError(500)
            raise core_api.APIError(500, "unexpected-error", message=str(error)) from error

    # If value is supplied among attrs, queue it to update port value, ignoring any errors
    if value is not _none and value is not None and port.is_enabled() and await port.is_writable():
        if await _is_valid_value(port, value):
            port.push_write(cast(PortValue, value))
        else:
            core_api.logger.warning("ignoring invalid value %s for %s", json_utils.dumps(value), port)

    await port.save()


async def wrap_error_with_port_id(port_id: str, func: Callable, *args, **kwargs) -> Any:
    try:
        result = func(*args, **kwargs)
        if inspect.isawaitable(result):
            result = await result
    except core_api.APIError as e:
        raise core_api.APIError(status=e.status, code=e.code, id=port_id, **e.params)
    except Exception as e:
        raise core_api.APIError(status=500, code="unexpected-error", message=str(e), id=port_id)

    return result


@core_api.api_call(core_api.ACCESS_LEVEL_VIEWONLY)
async def get_ports(request: core_api.APIRequest) -> list[Attributes]:
    return [await port.to_json() for port in sorted(core_ports.get_all(), key=lambda p: p.get_id())]


@core_api.api_call(core_api.ACCESS_LEVEL_VIEWONLY)
async def get_port(request: core_api.APIRequest, port_id: str) -> Attributes:
    port = core_ports.get(port_id)
    if port is None:
        raise core_api.APIError(404, "no-such-port")

    return await port.to_json()


@core_api.api_call(core_api.ACCESS_LEVEL_ADMIN)
async def put_ports(request: core_api.APIRequest, params: GenericJSONList) -> None:
    if not settings.core.backup_support:
        raise core_api.APIError(404, "no-such-function")

    core_api_schema.validate(params, core_api_schema.PUT_PORTS)

    core_api.logger.debug("restoring ports")

    # Disable event handling during the processing of this request, as we're going to trigger a full-update at the end
    core_events.disable()

    # Temporarily disable core updating (port polling, expression evaluating and value-change handling)
    core_main.pause()

    try:
        # Remove all (local) virtual ports
        for port in list(core_ports.get_all()):
            if not isinstance(port, core_vports.VirtualPort):
                continue

            await port.remove()
            await core_vports.remove(port.get_id())

        # Reset ports
        await core_ports.reset()
        if settings.slaves.enabled:
            await slaves.reset_ports()
        for port in list(core_ports.get_all()):
            await port.reset()

        add_port_schema: GenericJSONDict = core_api_schema.POST_PORTS.copy()
        add_port_schema["additionalProperties"] = True

        # Restore supplied attributes
        for attrs in params:
            id_ = attrs.get("id")
            if id_ is None:
                core_api.logger.warning("ignoring entry without id")
                continue

            port = core_ports.get(id_)

            # Virtual ports must be added first (unless they belong to a slave)
            virtual = attrs.get("virtual")
            if port is not None:  # port already exists so it probably belongs to a slave
                virtual = False
            if slaves_devices.get_port_owner(id_):  # id indicates that port belongs to a slave
                virtual = False
            if "provisioning" in attrs:  # a clear indication that port belongs to a slave
                virtual = False

            if virtual:
                await wrap_error_with_port_id(id_, core_api_schema.validate, attrs, add_port_schema)
                port = await wrap_error_with_port_id(id_, add_virtual_port, attrs)

            if port is None:
                core_api.logger.warning('ignoring unknown port id "%s"', id_)
                continue

            if isinstance(port, slaves_ports.SlavePort):
                core_api.logger.debug('restoring slave port "%s"', id_)

                # For slave ports, ignore any attributes that are not kept on master
                attrs = {n: v for n, v in attrs.items() if n in ("tag", "expression")}
            else:
                core_api.logger.debug('restoring local port "%s"', id_)

            await wrap_error_with_port_id(id_, set_port_attrs, port, attrs, ignore_extra_attrs=True)

    finally:
        core_main.resume()
        core_events.enable()

    await core_events.trigger_full_update()

    core_api.logger.debug("ports restore done")


@core_api.api_call(core_api.ACCESS_LEVEL_ADMIN)
async def patch_ports(request: core_api.APIRequest, params: GenericJSONList) -> None:
    if not settings.core.backup_support:
        raise core_api.APIError(404, "no-such-function")

    core_api_schema.validate(params, core_api_schema.PATCH_PORTS)

    core_api.logger.debug("patching ports")

    # Disable event handling during the processing of this request, as we're going to trigger a full-update at the end
    core_events.disable()

    # Temporarily disable core updating (port polling, expression evaluating and value-change handling)
    core_main.pause()

    try:
        # Remove all (local) virtual ports, but preserve persisted data
        for port in list(core_ports.get_all()):
            if not isinstance(port, core_vports.VirtualPort):
                continue

            await port.remove(persisted_data=False)
            await core_vports.remove(port.get_id())

        add_port_schema: GenericJSONDict = core_api_schema.POST_PORTS.copy()
        add_port_schema["additionalProperties"] = True

        # Restore supplied attributes
        for attrs in params:
            id_ = attrs.get("id")
            if id_ is None:
                core_api.logger.warning("ignoring entry without id")
                continue

            port = core_ports.get(id_)

            # Virtual ports must be added first (unless they belong to a slave)
            virtual = attrs.get("virtual")
            if port is not None:  # port already exists so it probably belongs to a slave
                virtual = False

            if slaves_devices.get_port_owner(id_):  # id indicates that port belongs to a slave
                virtual = False
            if "provisioning" in attrs:  # a clear indication that port belongs to a slave
                virtual = False

            if virtual:
                await wrap_error_with_port_id(id_, core_api_schema.validate, attrs, add_port_schema)
                port = await wrap_error_with_port_id(id_, add_virtual_port, attrs)

            if port is None:
                core_api.logger.warning('ignoring unknown port id "%s"', id_)
                continue

            if isinstance(port, slaves_ports.SlavePort):
                core_api.logger.debug('restoring slave port "%s"', id_)

                # For slave ports, ignore any attributes that are not kept on master
                attrs = {n: v for n, v in attrs.items() if n in ("tag", "expression")}
            else:
                core_api.logger.debug('restoring local port "%s"', id_)

            await wrap_error_with_port_id(id_, set_port_attrs, port, attrs, ignore_extra_attrs=True)

    finally:
        core_main.resume()
        core_events.enable()

    await core_events.trigger_full_update()

    core_api.logger.debug("ports restore done")


@core_api.api_call(core_api.ACCESS_LEVEL_ADMIN)
async def patch_port(request: core_api.APIRequest, port_id: str, params: Attributes) -> None:
    port = core_ports.get(port_id)
    if port is None:
        raise core_api.APIError(404, "no-such-port")

    await set_port_attrs(port, params, ignore_extra_attrs=False)


@core_api.api_call(core_api.ACCESS_LEVEL_ADMIN)
async def post_ports(request: core_api.APIRequest, params: GenericJSONDict) -> Attributes:
    core_api_schema.validate(params, core_api_schema.POST_PORTS)
    port = await add_virtual_port(params)

    return await port.to_json()


@core_api.api_call(core_api.ACCESS_LEVEL_ADMIN)
async def delete_port(request: core_api.APIRequest, port_id: str) -> None:
    port = core_ports.get(port_id)
    if not port:
        raise core_api.APIError(404, "no-such-port")

    if not isinstance(port, core_vports.VirtualPort):
        raise core_api.APIError(400, "port-not-removable")

    await port.remove()
    await core_vports.remove(port_id)


@core_api.api_call(core_api.ACCESS_LEVEL_VIEWONLY)
async def get_port_value(request: core_api.APIRequest, port_id: str) -> NullablePortValue:
    port = core_ports.get(port_id)
    if port is None:
        raise core_api.APIError(404, "no-such-port")

    if not port.is_enabled():
        return None

    return port.get_last_read_value()


@core_api.api_call(core_api.ACCESS_LEVEL_NORMAL)
async def patch_port_value(request: core_api.APIRequest, port_id: str, params: PortValue) -> None:
    request_time = asyncio.get_running_loop().time()

    port = core_ports.get(port_id)
    if port is None:
        raise core_api.APIError(404, "no-such-port")

    timeout_str = request.query.get("timeout")
    timeout = 0
    if timeout_str is not None:
        try:
            timeout = float(timeout_str)
        except ValueError:
            raise core_api.APIError(400, "invalid-field", field="timeout") from None

        # Written this way so that NaN, which fails every comparison, is rejected too
        if not 0 <= timeout <= MAX_VALUE_TIMEOUT:
            raise core_api.APIError(400, "invalid-field", field="timeout")

    try:
        core_api_schema.validate(params, await port.get_value_schema())
    except core_api.APIError:
        # Transform any validation error into an invalid-field APIError for value
        raise core_api.APIError(400, "invalid-value") from None

    value = params

    # Step validation
    step = await port.get_attr("step")
    min_ = await port.get_attr("min")
    if not _is_on_step(value, min_, step):
        raise core_api.APIError(400, "invalid-value")

    if not port.is_enabled():
        raise core_api.APIError(400, "port-disabled")

    if not await port.is_writable():
        raise core_api.APIError(400, "read-only-port")

    # The timeout covers the whole call, including the wait in the write queue and the write itself. A value that
    # times out stays queued and is still written.
    write_timeout = asyncio.timeout_at(request_time + timeout if timeout else None)
    try:
        async with write_timeout:
            await port.push_write_and_wait(value)
    except core_ports.PortTimeout as e:
        raise core_api.APIError(500, "port-timeout") from e
    except core_ports.PortDisabled as e:
        raise core_api.APIError(400, "port-disabled") from e
    except core_ports.PortError as e:
        raise core_api.APIError(500, "port-error", message=str(e)) from e
    except core_api.APIError:
        raise
    except Exception as e:
        if write_timeout.expired():
            raise core_api.APIError(500, "value-timeout") from e

        # Transform any unhandled exception into APIError(500)
        raise core_api.APIError(500, "unexpected-error", message=str(e)) from e

    if timeout:
        remaining = timeout - (asyncio.get_running_loop().time() - request_time)
        if not await port.wait_for_read_value(value, timeout=remaining):
            raise core_api.APIError(500, "value-timeout")


@core_api.api_call(core_api.ACCESS_LEVEL_NORMAL)
async def patch_port_sequence(request: core_api.APIRequest, port_id: str, params: GenericJSONDict) -> None:
    port = core_ports.get(port_id)
    if port is None:
        raise core_api.APIError(404, "no-such-port")

    core_api_schema.validate(params, core_api_schema.PATCH_PORT_SEQUENCE)

    values = params["values"]
    delays = params["delays"]
    repeat = params["repeat"]

    if len(values) != len(delays):
        raise core_api.APIError(400, "invalid-field", field="delays")

    value_schema = await port.get_value_schema()
    step = await port.get_attr("step")
    min_ = await port.get_attr("min")
    for value in values:
        # Translate any APIError generated when validating value schema into an invalid-field APIError on value
        try:
            core_api_schema.validate(value, value_schema)
        except core_api.APIError:
            raise core_api.APIError(400, "invalid-field", field="values") from None

        # Step validation
        if not _is_on_step(value, min_, step):
            raise core_api.APIError(400, "invalid-field", field="values")

    if not port.is_enabled():
        raise core_api.APIError(400, "port-disabled")

    if not await port.is_writable():
        raise core_api.APIError(400, "read-only-port")

    if await port.get_attr("expression"):
        raise core_api.APIError(400, "port-with-expression")

    try:
        await port.set_sequence(values, delays, repeat)
    except Exception as e:
        # Transform any unhandled exception into APIError(500)
        raise core_api.APIError(500, "unexpected-error", message=str(e)) from e


@core_api.api_call(core_api.ACCESS_LEVEL_VIEWONLY)
async def get_port_history(request: core_api.APIRequest, port_id: str) -> GenericJSONList:
    port = core_ports.get(port_id)
    if port is None:
        raise core_api.APIError(404, "no-such-port")

    query = request.query

    from_str = query.get("from")
    timestamps_str = query.get("timestamps")

    if from_str is None and timestamps_str is None:
        raise core_api.APIError(400, "missing-field", field="from")

    if from_str:
        try:
            from_timestamp = int(from_str)
        except ValueError:
            raise core_api.APIError(400, "invalid-field", field="from")

        if from_timestamp < 0:
            raise core_api.APIError(400, "invalid-field", field="from")
    else:
        from_timestamp = None

    to_str = query.get("to")
    to_timestamp = int(time.time() * 1000)
    if to_str is not None:
        try:
            to_timestamp = int(to_str)
        except ValueError:
            raise core_api.APIError(400, "invalid-field", field="to") from None

        if to_timestamp < 0:
            raise core_api.APIError(400, "invalid-field", field="to")

    limit_str = query.get("limit")
    limit = 1000  # default
    if limit_str is not None:
        try:
            limit = int(limit_str)
        except ValueError:
            raise core_api.APIError(400, "invalid-field", field="limit") from None

        if limit < 1 or limit > 10000:
            raise core_api.APIError(400, "invalid-field", field="limit")

    timestamps = None
    if timestamps_str is not None:
        timestamps = timestamps_str.split(",")
        try:
            timestamps = [int(t) for t in timestamps]
        except ValueError:
            raise core_api.APIError(400, "invalid-field", field="timestamps")

        if any((t < 0) for t in timestamps):
            raise core_api.APIError(400, "invalid-field", field="timestamps")

    if timestamps is not None:
        samples = await core_history.get_samples_by_timestamp(port, timestamps)
        samples = list(samples)
    else:
        samples = await core_history.get_samples_slice(port, from_timestamp, to_timestamp, limit)
        samples = [{"timestamp": s[0], "value": s[1]} for s in samples]

    return samples


@core_api.api_call(core_api.ACCESS_LEVEL_ADMIN)
async def delete_port_history(request: core_api.APIRequest, port_id: str) -> None:
    port = core_ports.get(port_id)
    if port is None:
        raise core_api.APIError(404, "no-such-port")

    query = request.query

    from_str = query.get("from")
    if from_str is None:
        raise core_api.APIError(400, "missing-field", field="from")

    try:
        from_timestamp = int(from_str)
    except ValueError:
        raise core_api.APIError(400, "invalid-field", field="from") from None

    if from_timestamp < 0:
        raise core_api.APIError(400, "invalid-field", field="from")

    to_str = query.get("to")
    if to_str is None:
        raise core_api.APIError(400, "missing-field", field="to")

    try:
        to_timestamp = int(to_str)
    except ValueError:
        raise core_api.APIError(400, "invalid-field", field="to") from None

    if to_timestamp < 0:
        raise core_api.APIError(400, "invalid-field", field="to")

    await core_history.remove_samples([port], from_timestamp, to_timestamp)
