import logging

from qtoggleserver import peripherals
from qtoggleserver.core import api as core_api
from qtoggleserver.core.api import schema as core_api_schema
from qtoggleserver.core.typing import GenericJSONDict, GenericJSONList
from qtoggleserver.peripherals.api import schema as peripherals_api_schema
from qtoggleserver.slaves import devices as slaves_devices
from qtoggleserver.utils.driver import ReservedParamError


logger = logging.getLogger(__name__)


def _is_slave_prefix(name: str | None) -> bool:
    """Tell if a peripheral name would put its ports under a slave's `<slave name>.` prefix."""
    return bool(name) and slaves_devices.get(name.split(".", 1)[0]) is not None


# Fields of `Peripheral.to_json()` that a client may send back, as a restored backup does. They must not reach the
# driver, whose own params may use the same names (e.g. `ports`).
_OUTPUT_ONLY_FIELDS = ("id", "enabled", "online", "ports")


def _without_output_fields(args: GenericJSONDict) -> GenericJSONDict:
    return {k: v for k, v in args.items() if k not in _OUTPUT_ONLY_FIELDS}


@core_api.api_call(core_api.ACCESS_LEVEL_ADMIN)
async def get_peripherals(request: core_api.APIRequest) -> GenericJSONList:
    return [p.to_json() for p in peripherals.get_all()]


@core_api.api_call(core_api.ACCESS_LEVEL_ADMIN)
async def post_peripherals(request: core_api.APIRequest, params: GenericJSONDict) -> GenericJSONDict:
    core_api_schema.validate(params, peripherals_api_schema.POST_PERIPHERALS)
    args = _without_output_fields(params)
    args.setdefault("params", {})

    name = args.get("name")
    if name and peripherals.get(name):
        raise core_api.APIError(400, "duplicate-peripheral")

    # A named peripheral calls its ports `<name>.<port id>`, and a slave's name is reserved for its own ports
    if _is_slave_prefix(name):
        raise core_api.APIError(400, "duplicate-peripheral")

    try:
        peripheral = await peripherals.add(args)
    except peripherals.DriverLoadError:
        raise core_api.APIError(404, "no-such-driver")
    except peripherals.DuplicatePeripheral:
        raise core_api.APIError(400, "duplicate-peripheral")
    except ReservedParamError:
        raise core_api.APIError(400, "invalid-field", field="params")
    except TypeError as e:
        if "arguments" in str(e):
            raise core_api.APIError(400, "invalid-field", field="params")
        else:
            raise core_api.APIError(400, "invalid-request", details=str(e))
    except Exception as e:
        raise core_api.APIError(400, "invalid-request", details=str(e))

    # Always trigger add event before initializing ports
    await peripheral.trigger_add()

    try:
        await peripheral.init_ports()
    except Exception as e:
        await peripherals.remove(peripheral.get_id())
        await peripheral.trigger_remove()
        raise core_api.APIError(400, "invalid-request", details=str(e))

    # The add event went out before the ports existed
    await peripheral.trigger_update()

    return peripheral.to_json()


@core_api.api_call(core_api.ACCESS_LEVEL_ADMIN)
async def delete_peripheral(request: core_api.APIRequest, peripheral_id: str) -> None:
    p = peripherals.get(peripheral_id)
    if not p:
        raise core_api.APIError(404, "no-such-peripheral")
    if p.is_static():
        raise core_api.APIError(400, "peripheral-not-removable")

    await p.cleanup_ports(persisted_data=True)
    await peripherals.remove(peripheral_id, persisted_data=True)
    await p.trigger_remove()


async def _restore_peripheral(old_args: GenericJSONDict) -> None:
    """Attempt to restore a peripheral from its saved args after a failed update."""
    peripheral_id = old_args["id"]
    logger.warning('restoring old peripheral "%s" after failed update', peripheral_id)
    try:
        old_p = await peripherals.add(old_args)
        await old_p.init_ports()
    except Exception:
        logger.critical('failed to restore old peripheral "%s"', peripheral_id, exc_info=True)


@core_api.api_call(core_api.ACCESS_LEVEL_ADMIN)
async def patch_peripheral(
    request: core_api.APIRequest, peripheral_id: str, params: GenericJSONDict
) -> GenericJSONDict:
    core_api_schema.validate(params, peripherals_api_schema.PATCH_PERIPHERAL)

    p = peripherals.get(peripheral_id)
    if not p:
        raise core_api.APIError(404, "no-such-peripheral")
    if p.is_static():
        raise core_api.APIError(400, "peripheral-not-removable")

    # Check if any structural changes (driver, name, params, or force_enabled)
    old_driver = p.get_driver()
    old_name = p.get_name()
    old_params = p.get_params()
    old_force_enabled = p.get_force_enabled()
    new_driver = params.get("driver", old_driver)
    new_name = params.get("name", old_name)
    new_params = params.get("params", old_params)
    new_force_enabled = params.get("force_enabled", old_force_enabled)

    # A named peripheral calls its ports `<name>.<port id>`, and a slave's name is reserved for its own ports
    if new_name != old_name and _is_slave_prefix(new_name):
        raise core_api.APIError(400, "duplicate-peripheral")

    structural_change = (
        old_driver != new_driver
        or old_name != new_name
        or old_params != new_params
        or old_force_enabled != new_force_enabled
    )

    # Apply non-structural changes immediately
    if "display_name" in params:
        p.set_display_name(params["display_name"])

    # If only non-structural changes, return early
    if not structural_change:
        await peripherals.update(p)
        await p.trigger_update()
        return p.to_json()

    # For structural changes, perform full removal/re-add

    # Save old args for potential rollback if the new add fails
    old_args: GenericJSONDict = {
        "id": p.get_id(),
        "driver": p.get_driver(),
        "name": p.get_name(),
        "display_name": p.get_display_name(),
        "force_enabled": p.get_force_enabled(),
        "params": p.get_params().copy(),
    }

    args: GenericJSONDict = old_args.copy()
    args.update(_without_output_fields(params))
    args.setdefault("params", {})

    # Only a rename changes the id
    renamed = (old_name or None) != (new_name or None)
    if renamed:
        logger.info('renaming peripheral "%s" to "%s"', old_name, new_name)
        del args["id"]

        # Phase 1: Prepare migration by copying persisted data (keeps old data intact for rollback)
        await peripherals.prepare_migration(p, new_name)

    # Consumers are told about the removed ports once we know whether they come back
    await p.cleanup_ports(persisted_data=False, trigger_event=False)
    await peripherals.remove(peripheral_id, persisted_data=False)

    try:
        new_p = await peripherals.add(args)
    except Exception as e:
        for port in p.get_ports():
            await port.trigger_remove(permanent=False)
        await _restore_peripheral(old_args)
        if isinstance(e, peripherals.DriverLoadError):
            raise core_api.APIError(404, "no-such-driver")
        if isinstance(e, peripherals.DuplicatePeripheral):
            raise core_api.APIError(400, "duplicate-peripheral")
        if isinstance(e, ReservedParamError) or (isinstance(e, TypeError) and "arguments" in str(e)):
            raise core_api.APIError(400, "invalid-field", field="params")
        raise core_api.APIError(400, "invalid-request", details=str(e))

    # The old peripheral is gone for good, so ports whose id changes won't come back
    for port in p.get_ports():
        new_port_id = f"{new_name}.{port.get_initial_id()}" if new_name else port.get_initial_id()
        await port.trigger_remove(permanent=port.get_id() != new_port_id)

    # Phase 2: The new peripheral replaces the old one even if its ports fail, so the old data must go
    if renamed:
        await peripherals.cleanup_migration(p, new_name)

    try:
        await new_p.init_ports()
    except Exception as e:
        logger.exception("failed to initialize ports for %s", new_p)
        new_p.set_force_enabled(False)
        await new_p.disable()
        await peripherals.update(new_p)
        raise core_api.APIError(400, "invalid-request", details=str(e))

    await new_p.trigger_update()
    return new_p.to_json()


@core_api.api_call(core_api.ACCESS_LEVEL_ADMIN)
async def put_peripherals(request: core_api.APIRequest, params: GenericJSONList) -> None:
    core_api_schema.validate(params, peripherals_api_schema.PUT_PERIPHERALS)

    logger.debug("restoring peripherals")

    for p in list(peripherals.get_all()):
        if p.is_static():
            continue
        await p.cleanup_ports(persisted_data=True)
        await peripherals.remove(p.get_id(), persisted_data=True)
        await p.trigger_remove()

    peripheral_list = []
    for args in params:
        # Peripherals without a name keep the id they had
        args = _without_output_fields(args) | {"id": args.get("id")}
        if args.pop("static", None):
            continue
        args.setdefault("params", {})

        # A named peripheral calls its ports `<name>.<port id>`, and a slave's name is reserved for its own ports
        name = args.get("name")
        if _is_slave_prefix(name):
            logger.error('skipping peripheral "%s": its ports would take the prefix of a slave device', name)
            continue

        try:
            p = await peripherals.add(args)
        except Exception:
            logger.exception('failed to restore peripheral from args "%s"', args)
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
