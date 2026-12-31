import asyncio
import inspect
import re
import time
import urllib.parse

from collections.abc import Callable
from typing import Any

from qtoggleserver.conf import settings
from qtoggleserver.core import api as core_api
from qtoggleserver.core import events as core_events
from qtoggleserver.core import main as core_main
from qtoggleserver.core import responses as core_responses
from qtoggleserver.core.api import auth as core_api_auth
from qtoggleserver.core.api import schema as core_api_schema
from qtoggleserver.core.typing import GenericJSONDict, GenericJSONList
from qtoggleserver.slaves import devices as slaves_devices
from qtoggleserver.slaves import exceptions as slaves_exceptions
from qtoggleserver.slaves import utils as slaves_utils

from .. import schema as api_schema


_LONG_TIMEOUT_API_CALLS = [
    ("PATCH", re.compile(r"/device/?")),
    ("GET", re.compile(r"/firmware/?")),
    ("PATCH", re.compile(r"/firmware/?")),
    ("PATCH", re.compile(r"/ports/[^/]+/?")),
    ("PATCH", re.compile(r"/ports/[^/]+/value/?")),
    ("POST", re.compile(r"/devices/?")),
    ("PATCH", re.compile(r"/devices/[^/]+/?")),
    # These wait for handlers to finish with their events
    ("PUT", re.compile(r"/event-handlers/?")),
    ("PATCH", re.compile(r"/event-handlers/[^/]+/?")),
    ("DELETE", re.compile(r"/event-handlers/[^/]+/?")),
]


# Query arguments of the forward call itself; the slave gets all others
_FORWARD_QUERY_ARGS = ("override_disabled", "override_offline", "timeout")


async def add_slave_device(properties: GenericJSONDict) -> slaves_devices.Slave:
    properties = properties.copy()  # work on copy, don't mess up incoming argument

    scheme = properties.pop("scheme")
    host = properties.pop("host")
    port = properties.pop("port")
    path = properties.pop("path")
    admin_password = properties.pop("admin_password", None)
    admin_password_hash = properties.pop("admin_password_hash", None)
    poll_interval = properties.pop("poll_interval", 0)
    listen_enabled = properties.pop("listen_enabled", None)

    # Look for slave duplicate
    for slave in slaves_devices.get_all():
        if (
            slave.get_scheme() == scheme
            and slave.get_host() == host
            and slave.get_port() == port
            and slave.get_path() == path
        ):
            raise core_api.APIError(400, "duplicate-device")

    if poll_interval and listen_enabled:
        raise core_api.APIError(400, "listening-and-polling")

    # Ensure admin password is supplied, in a way or another
    if admin_password is None and admin_password_hash is None:
        raise core_api.APIError(400, "missing-field", field="admin_password")

    try:
        slave = await slaves_devices.add(
            scheme,
            host,
            port,
            path,
            poll_interval,
            listen_enabled,
            admin_password=admin_password,
            admin_password_hash=admin_password_hash,
            **properties,
        )
    except (
        core_responses.HostUnreachable,
        core_responses.NetworkUnreachable,
        core_responses.UnresolvableHostname,
    ) as e:
        raise core_api.APIError(500, "unreachable") from e
    except core_responses.ConnectionRefused as e:
        raise core_api.APIError(500, "connection-refused") from e
    except core_responses.InvalidJson as e:
        raise core_api.APIError(500, "invalid-device") from e
    except core_responses.Timeout as e:
        raise core_api.APIError(500, "device-timeout") from e
    except slaves_exceptions.InvalidDevice as e:
        raise core_api.APIError(500, "invalid-device") from e
    except slaves_exceptions.NoListenSupport as e:
        raise core_api.APIError(400, "no-listen-support") from e
    except slaves_exceptions.DeviceAlreadyExists as e:
        raise slaves_exceptions.adapt_api_error(e) from e
    except core_api.APIError:
        raise

    except core_responses.HTTPError as e:
        # We need to treat the 401/403 slave responses as a 400
        if e.status in (401, 403):
            raise core_api.APIError(400, "forbidden") from e

        raise core_api.APIError.from_http_error(e) from e
    except Exception as e:
        raise slaves_exceptions.adapt_api_error(e) from e

    return slave


async def add_slave_device_retry_disabled(properties: GenericJSONDict) -> slaves_devices.Slave:
    try:
        return await add_slave_device(properties)
    except core_api.APIError:
        if properties.get("enabled", True):
            core_api.logger.warning("adding device failed, adding it as disabled", exc_info=True)
            return await add_slave_device(dict(properties, enabled=False))
        else:
            raise


async def wrap_error_with_index(index: int, func: Callable, *args, **kwargs) -> Any:
    try:
        result = func(*args, **kwargs)
        if inspect.isawaitable(result):
            result = await result
    except core_api.APIError as e:
        raise core_api.APIError(status=e.status, code=e.code, index=index, **e.params)
    except TimeoutError:
        raise core_api.APIError(status=500, code="device-timeout", index=index)
    except Exception as e:
        raise core_api.APIError(status=500, code="unexpected-error", message=str(e), index=index)

    return result


@core_api.api_call(core_api.ACCESS_LEVEL_ADMIN)
async def get_slave_devices(request: core_api.APIRequest) -> GenericJSONList:
    return [slave.to_json() for slave in slaves_devices.get_all()]


@core_api.api_call(core_api.ACCESS_LEVEL_ADMIN)
async def put_slave_devices(request: core_api.APIRequest, params: GenericJSONList) -> None:
    if not settings.core.backup_support:
        raise core_api.APIError(404, "no-such-function")

    core_api_schema.validate(params, api_schema.PUT_SLAVE_DEVICES)

    core_api.logger.debug("restoring slave devices")

    # Disable event handling during the processing of this request, as we're going to trigger a full-update at the end
    core_events.pause()

    # Temporarily disable core updating (port polling, expression evaluating and value-change handling)
    core_main.pause()

    try:
        # Remove all slave devices
        for slave in list(slaves_devices.get_all()):
            await slaves_devices.remove(slave)

        add_device_schema: GenericJSONDict = api_schema.POST_SLAVE_DEVICES.copy()
        add_device_schema["additionalProperties"] = True

        # Validate supplied slave properties
        for index, properties in enumerate(params):
            await wrap_error_with_index(index, core_api_schema.validate, properties, add_device_schema)

        # Add slave devices
        add_slave_futures = []
        for index, properties in enumerate(params):
            add_slave_future = wrap_error_with_index(index, add_slave_device_retry_disabled, properties)
            add_slave_futures.append(add_slave_future)

        added_slaves = await asyncio.gather(*add_slave_futures)

        # Wait for devices to come online
        wait_online_futures = []
        for slave in added_slaves:
            if slave.is_enabled():
                wait_online_futures.append(slave.wait_online(timeout=settings.slaves.long_timeout))

        try:
            await asyncio.gather(*wait_online_futures)
        except TimeoutError:
            # Ignore timeouts; this is a best-effort API call
            pass

    finally:
        core_main.resume()
        core_events.resume()

    await core_events.trigger_full_update()

    core_api.logger.debug("slave devices restore done")


@core_api.api_call(core_api.ACCESS_LEVEL_ADMIN)
async def post_slave_devices(request: core_api.APIRequest, params: GenericJSONDict) -> GenericJSONDict:
    core_api_schema.validate(params, api_schema.POST_SLAVE_DEVICES)
    slave = await add_slave_device(params)

    return slave.to_json()


@core_api.api_call(core_api.ACCESS_LEVEL_ADMIN)
async def patch_slave_device(request: core_api.APIRequest, name: str, params: GenericJSONDict) -> None:
    core_api_schema.validate(params, api_schema.PATCH_SLAVE_DEVICE)

    slave = slaves_devices.get(name)
    if not slave:
        raise core_api.APIError(404, "no-such-device")

    if params.get("enabled") is True and not slave.is_enabled():
        await slave.enable()
    elif params.get("enabled") is False and slave.is_enabled():
        await slave.disable()

    if params.get("poll_interval") and params.get("listen_enabled"):
        raise core_api.APIError(400, "listening-and-polling")

    if params.get("poll_interval") is not None:
        slave.set_poll_interval(params["poll_interval"])

    if params.get("listen_enabled") is not None:
        if params["listen_enabled"]:
            # We need to know if device supports listening; we therefore call GET /device before enabling it

            if slave.is_enabled():
                try:
                    attrs = await slave.api_call("GET", "/device")
                except Exception as e:
                    raise slaves_exceptions.adapt_api_error(e) from e

                if "listen" not in attrs["flags"]:
                    raise core_api.APIError(400, "no-listen-support")

            slave.enable_listen()
        else:
            slave.disable_listen()

    await slave.save()
    await slave.trigger_update()


@core_api.api_call(core_api.ACCESS_LEVEL_ADMIN)
async def slave_device_forward(
    request: core_api.APIRequest,
    name: str,
    path: str,
    params: GenericJSONDict | None = None,
    internal_use: bool = False,
) -> Any:
    slave = slaves_devices.get(name)

    if not slave:
        raise core_api.APIError(404, "no-such-device")

    if not internal_use:
        if not path.startswith("/"):
            path = "/" + path

        if path.startswith("/listen"):
            raise core_api.APIError(404, "no-such-function")

    is_device_path = path.removesuffix("/") == "/device"
    if is_device_path and request.method == "PATCH" and isinstance(params, dict):
        params = slave.drop_hidden_by_master(params)

    # Once the slave has a new name that the master can't use, it's too late to refuse it
    new_name = params.get("name") if is_device_path and isinstance(params, dict) else None
    if new_name and isinstance(new_name, str) and new_name != name:
        try:
            slave.check_name(new_name)
        except slaves_exceptions.DeviceAlreadyExists as e:
            raise slaves_exceptions.adapt_api_error(e) from e

    intercepted, response = await slave.intercept_request(request.method, path, params, request)
    if intercepted:
        return response

    override_disabled = request.query.get("override_disabled")
    if not slave.is_enabled() and (override_disabled != "true"):
        raise core_api.APIError(404, "device-disabled")

    override_offline = request.query.get("override_offline")
    if (not slave.is_online() or not slave.is_ready()) and (override_offline != "true"):
        raise core_api.APIError(500, "device-offline")

    timeout = request.query.get("timeout")
    if timeout is not None:
        try:
            timeout = int(timeout)
        except ValueError:
            raise core_api.APIError(400, "invalid-field", field="timeout") from None
    else:
        # Use default slave timeout unless API call requires longer timeout
        timeout = settings.slaves.timeout
        for m, path_re in _LONG_TIMEOUT_API_CALLS:
            if request.method == m and path_re.fullmatch(path):
                timeout = settings.slaves.long_timeout
                break

    query = {k: v for k, v in request.query.items() if k not in _FORWARD_QUERY_ARGS}
    if query:
        path = f"{path}?{urllib.parse.urlencode(query)}"

    try:
        response = await slave.api_call(request.method, path, params, timeout=timeout, retry_counter=None)
    except Exception as e:
        raise slaves_exceptions.adapt_api_error(e) from e

    if is_device_path and request.method == "GET":
        response = slaves_utils.hide_sensitive(response)

    return response


@core_api.api_call(core_api.ACCESS_LEVEL_ADMIN)
async def delete_slave_device(request: core_api.APIRequest, name: str) -> None:
    slave = slaves_devices.get(name)
    if not slave:
        raise core_api.APIError(404, "no-such-device")

    await slaves_devices.remove(slave)


@core_api.api_call(core_api.ACCESS_LEVEL_NONE)
async def post_slave_device_events(request: core_api.APIRequest, name: str, params: GenericJSONDict) -> None:
    slave = slaves_devices.get(name)
    if not slave:
        raise core_api.APIError(404, "no-such-device")

    # Slave events endpoint has special privilege requirements: its token signature must be validated using slave admin
    # password

    auth = request.headers.get("Authorization")
    if not auth:
        slave.warning("missing authorization header")
        raise core_api.APIError(401, "authentication-required")

    try:
        core_api_auth.parse_auth_header(
            auth, core_api_auth.ORIGIN_DEVICE, lambda u: slave.get_admin_password_hash(), require_usr=False
        )
    except core_api_auth.AuthError as e:
        slave.warning(str(e))
        raise core_api.APIError(401, "authentication-required") from e

    core_api_schema.validate(params, api_schema.POST_SLAVE_DEVICE_EVENTS)

    if slave.get_poll_interval() > 0:
        raise core_api.APIError(400, "polling-enabled")

    if slave.is_listen_enabled():
        raise core_api.APIError(400, "listening-enabled")

    # At this point we can be sure the slave is permanently offline

    # The master doesn't write to a permanently offline slave directly, so the arrival time is enough here
    try:
        await slave.handle_event(params, int(time.time() * 1000))
    except Exception as e:
        raise core_api.APIError(500, "unexpected-error", message=str(e)) from e

    slave.update_last_seen()
    await slave.save()

    # As soon as we receive event requests (normally generated by a webhook), we can consider the device is temporarily
    # reachable, so we apply provisioning values and update data locally
    slave.schedule_provisioning_and_update(1)
