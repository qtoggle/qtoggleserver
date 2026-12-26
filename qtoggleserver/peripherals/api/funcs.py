import functools
import logging

from collections.abc import Awaitable, Callable
from typing import Any

from qtoggleserver import peripherals
from qtoggleserver.core import api as core_api
from qtoggleserver.core import ports as core_ports
from qtoggleserver.core.api import schema as core_api_schema
from qtoggleserver.core.typing import GenericJSONDict, GenericJSONList
from qtoggleserver.peripherals.api import schema as peripherals_api_schema
from qtoggleserver.slaves import devices as slaves_devices
from qtoggleserver.utils import drivers_api as drivers_api_utils


logger = logging.getLogger(__name__)


def _is_slave_prefix(name: str | None) -> bool:
    """Tell if a peripheral name would put its ports under a slave's `<slave name>.` prefix."""
    return bool(name) and slaves_devices.get(name.split(".", 1)[0]) is not None


# Fields of `Peripheral.to_json()` that a client may send back, as a restored backup does. They must not reach the
# driver, whose own params may use the same names (e.g. `ports`). Backups made by older versions have `static`.
_OUTPUT_ONLY_FIELDS = ("id", "driver_display_name", "static", "enabled", "online", "error", "ports")


def _without_output_fields(args: GenericJSONDict) -> GenericJSONDict:
    return {k: v for k, v in args.items() if k not in _OUTPUT_ONLY_FIELDS}


def _to_api_error(e: Exception) -> core_api.APIError:
    if isinstance(e, core_ports.DuplicatePort):
        return core_api.APIError(400, "duplicate-port", id=e.port_id)

    return drivers_api_utils.to_api_error(e, duplicate_code="duplicate-peripheral")


def _with_lock(func: Callable[..., Awaitable]) -> Callable[..., Awaitable]:
    """Run an API call while holding the lock, since a change of peripherals takes several steps."""

    @functools.wraps(func)
    async def wrapper(*args, **kwargs) -> Any:
        async with peripherals.lock:
            return await func(*args, **kwargs)

    return wrapper


@core_api.api_call(core_api.ACCESS_LEVEL_ADMIN)
async def get_peripherals(request: core_api.APIRequest) -> GenericJSONList:
    # Backups need the actual secrets, or restoring them on a new device would lose them
    hide_sensitive = request.query.get("secrets") != "true"

    return [p.to_json(hide_sensitive) for p in peripherals.get_all()]


@core_api.api_call(core_api.ACCESS_LEVEL_ADMIN)
async def get_peripheral_drivers(request: core_api.APIRequest) -> GenericJSONList:
    return await peripherals.get_drivers()


@core_api.api_call(core_api.ACCESS_LEVEL_ADMIN)
@_with_lock
async def post_peripherals(request: core_api.APIRequest, params: GenericJSONDict) -> GenericJSONDict:
    core_api_schema.validate(params, peripherals_api_schema.POST_PERIPHERALS)
    args = _without_output_fields(params)
    args.setdefault("params", {})

    # The secrets of a copy come hidden, as clients only know them so
    stored_params = {}
    if "copy_of" in args:
        original = peripherals.get(args.pop("copy_of"))
        if not original:
            raise core_api.APIError(404, "no-such-peripheral")
        stored_params = original.get_params()

    name = args.get("name")
    if name and peripherals.get(name):
        raise core_api.APIError(400, "duplicate-peripheral")

    # A named peripheral calls its ports `<name>.<port id>`, and a slave's name is reserved for its own ports
    if _is_slave_prefix(name):
        raise core_api.APIError(400, "duplicate-peripheral")

    try:
        args = peripherals.restore_hidden_params(args, stored_params)
        peripherals.check_params(args)
        peripheral = await peripherals.add(args)
    except Exception as e:
        raise _to_api_error(e)

    # Consumers must hear about the peripheral before its ports, but not at all if it is refused
    announced = False

    async def announce() -> None:
        nonlocal announced
        announced = True
        await peripheral.trigger_add()

    try:
        await peripheral.init_ports(refuse_duplicates=True, before_load=announce)
    except Exception as e:
        await peripheral.cleanup_ports(persisted_data=False)
        await peripherals.remove(peripheral.get_id())
        if announced:
            await peripheral.trigger_remove()
        raise _to_api_error(e)

    # The add event went out before the ports existed
    await peripheral.trigger_update()

    return peripheral.to_json()


@core_api.api_call(core_api.ACCESS_LEVEL_ADMIN)
@_with_lock
async def delete_peripheral(request: core_api.APIRequest, peripheral_id: str) -> None:
    p = peripherals.get(peripheral_id)
    if not p:
        raise core_api.APIError(404, "no-such-peripheral")

    await p.cleanup_ports(persisted_data=True)
    await peripherals.remove(peripheral_id, persisted_data=True)
    await p.trigger_remove()


@core_api.api_call(core_api.ACCESS_LEVEL_ADMIN)
@_with_lock
async def patch_peripheral(
    request: core_api.APIRequest, peripheral_id: str, params: GenericJSONDict
) -> GenericJSONDict:
    core_api_schema.validate(params, peripherals_api_schema.PATCH_PERIPHERAL)

    p = peripherals.get(peripheral_id)
    if not p:
        raise core_api.APIError(404, "no-such-peripheral")

    # Clients send back secrets as they got them, hidden
    if "params" in params:
        try:
            params = peripherals.restore_hidden_params(params, p.get_params())
        except Exception as e:
            raise _to_api_error(e)

    # Check if any structural changes (driver, name, profile, params, or force_enabled)
    old_driver = p.get_driver()
    old_name = p.get_name()
    old_profile_id = p.get_profile_id()
    old_params = p.get_params()
    old_force_enabled = p.get_force_enabled()
    new_driver = params.get("driver", old_driver)
    new_name = params.get("name", old_name)
    new_profile_id = params.get("profile_id", old_profile_id)
    new_params = params.get("params", old_params)
    new_force_enabled = params.get("force_enabled", old_force_enabled)

    # A named peripheral calls its ports `<name>.<port id>`, and a slave's name is reserved for its own ports
    if new_name != old_name and _is_slave_prefix(new_name):
        raise core_api.APIError(400, "duplicate-peripheral")

    # Moving the port data to a name in use would overwrite that of the other peripheral
    if new_name and peripherals.get(new_name) not in (None, p):
        raise core_api.APIError(400, "duplicate-peripheral")

    structural_change = (
        old_driver != new_driver
        or old_name != new_name
        or old_profile_id != new_profile_id
        or old_params != new_params
        or old_force_enabled != new_force_enabled
    )

    args: GenericJSONDict = p.to_persisted() | {"id": p.get_id()} | _without_output_fields(params)

    # Refuse wrong params before touching the peripheral. Unchanged ones may be wrong since an upgrade of the driver.
    if old_driver != new_driver or old_profile_id != new_profile_id or old_params != new_params:
        try:
            peripherals.check_params(args)
        except Exception as e:
            raise _to_api_error(e)

    # The display name can change without replacing the peripheral
    if not structural_change:
        if "display_name" in params:
            p.set_display_name(params["display_name"])
        await peripherals.update(p)
        await p.trigger_update()
        return p.to_json()

    # For structural changes, replace the peripheral with a new one
    try:
        return (await peripherals.rebuild(p, args)).to_json()
    except Exception as e:
        raise _to_api_error(e)


@core_api.api_call(core_api.ACCESS_LEVEL_ADMIN)
@_with_lock
async def put_peripherals(request: core_api.APIRequest, params: GenericJSONList) -> None:
    core_api_schema.validate(params, peripherals_api_schema.PUT_PERIPHERALS)

    logger.debug("restoring peripherals")

    old_params = {p.get_id(): p.get_params() for p in peripherals.get_all()}
    for p in list(peripherals.get_all()):
        await p.cleanup_ports(persisted_data=True)
        await peripherals.remove(p.get_id(), persisted_data=True)
        await p.trigger_remove()

    peripheral_list = []
    for args in params:
        # Peripherals without a name keep the id they had
        args = _without_output_fields(args) | {"id": args.get("id")}
        args.setdefault("params", {})

        # A named peripheral calls its ports `<name>.<port id>`, and a slave's name is reserved for its own ports
        name = args.get("name")
        if _is_slave_prefix(name):
            logger.error('skipping peripheral "%s": its ports would take the prefix of a slave device', name)
            continue

        try:
            # A backup may have hidden secrets, which only this device still knows
            p = await peripherals.restore(args, old_params.get(name or args["id"], {}))
        except Exception:
            logger.exception('failed to restore peripheral "%s"', name or args["id"] or args["driver"])
            continue
        peripheral_list.append(p)

    # First trigger add event, then init ports

    for p in peripheral_list:
        await p.trigger_add()

    for p in peripheral_list:
        try:
            await p.init_ports()
        except Exception:
            logger.exception("failed to initialize ports for %s", p)
            p.set_force_enabled(False)
            await p.disable()

        # The add event went out before the ports existed
        await p.trigger_update()
