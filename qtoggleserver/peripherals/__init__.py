import asyncio
import hashlib
import logging
import re

from collections.abc import ValuesView
from typing import Any

from qtoggleserver import persist
from qtoggleserver.conf import settings
from qtoggleserver.core.ports import BasePort
from qtoggleserver.utils import dynload as dynload_utils

from .exceptions import DriverLoadError, DuplicatePeripheral, InvalidPeripheralName
from .peripheral import NAME_PATTERN, Peripheral
from .peripheralport import PeripheralPort


__all__ = ["Peripheral", "PeripheralPort"]


logger = logging.getLogger(__name__)

_registered_peripherals: dict[str, Peripheral] = {}


def get_all() -> ValuesView[Peripheral]:
    return _registered_peripherals.values()


def get(peripheral_id: str) -> Peripheral | None:
    return _registered_peripherals.get(peripheral_id)


def _make_static_id(peripheral_class: type[Peripheral], params: dict[str, Any]) -> str:
    """Derive an id from the params. Peripherals from the config file aren't saved, so a random id wouldn't last."""

    def reorder(d: dict) -> tuple:
        return tuple((k, reorder(v)) if isinstance(v, dict) else v for k, v in sorted(d.items()))

    to_hash = f"{peripheral_class.__module__}.{peripheral_class.__name__}:None:{reorder(params)}"
    return f"{peripheral_class.ID_PREFIX}_{hashlib.sha256(to_hash.encode()).hexdigest()[:8]}"


async def add(peripheral_args: dict[str, Any], static: bool = False, persisted_data: bool = True) -> Peripheral:
    class_path = peripheral_args["driver"]

    # Config and persisted data skip the API schema, so check the name here too
    name = peripheral_args.get("name")
    if name and not re.match(NAME_PATTERN, name):
        raise InvalidPeripheralName(f"Invalid peripheral name {name}")

    logger.debug('creating peripheral with driver "%s"', class_path)
    try:
        peripheral_class = dynload_utils.load_attr(class_path)
    except dynload_utils.DynloadError as e:
        raise DriverLoadError(str(e)) from e

    fields, params = peripheral_class.split_args(peripheral_args)
    id_ = _make_static_id(peripheral_class, params) if static else peripheral_args.get("id")
    p: Peripheral = peripheral_class.create(class_path, fields | {"static": static}, params, id_)
    if p.get_id() in _registered_peripherals:
        raise DuplicatePeripheral(f"Peripheral {p.get_id()} already exists")

    p.debug("initializing")
    await p.handle_init()
    _registered_peripherals[p.get_id()] = p

    if not static and persisted_data:
        persist_data = p.to_persisted()
        await persist.replace("peripherals", p.get_id(), persist_data)

    return p


async def remove(peripheral_id: str, persisted_data: bool = True) -> None:
    p = _registered_peripherals[peripheral_id]

    p.debug("cleaning up")
    await p.handle_cleanup()
    _registered_peripherals.pop(peripheral_id)
    await p.stop_ports_update()

    logger.debug("peripheral %s removed", peripheral_id)

    if persisted_data:
        await persist.remove("peripherals", filt={"id": peripheral_id})


async def update(p: Peripheral) -> None:
    """Update the persisted state of an existing peripheral (non-static)."""
    if p.is_static():
        return

    persist_data = p.to_persisted()
    await persist.replace("peripherals", p.get_id(), persist_data)


async def prepare_migration(p: Peripheral, new_name: str | None) -> None:
    """Copy the port data of a peripheral that is about to be renamed to the new port ids (phase 1).

    The old data stays until `cleanup_migration()`, so that a failed rename loses nothing."""

    for port in p.get_ports():
        old_port_id = port.get_id()
        initial_id = port.get_initial_id()
        new_port_id = f"{new_name}.{initial_id}" if new_name else initial_id

        if old_port_id == new_port_id:
            continue

        logger.debug('copying port persisted data from "%s" to "%s"', old_port_id, new_port_id)
        data = await persist.get(BasePort.PERSIST_COLLECTION, old_port_id)
        if data:
            await persist.replace(BasePort.PERSIST_COLLECTION, new_port_id, dict(data, id=new_port_id))


async def cleanup_migration(p: Peripheral, new_name: str | None) -> None:
    """Delete the old port data and the old peripheral entry, once the new peripheral has been added (phase 2)."""

    old_id = p.get_id()

    for port in p.get_ports():
        old_port_id = port.get_id()
        initial_id = port.get_initial_id()
        new_port_id = f"{new_name}.{initial_id}" if new_name else initial_id

        if old_port_id == new_port_id:
            continue

        logger.debug('removing old port persisted data "%s"', old_port_id)
        await persist.remove(BasePort.PERSIST_COLLECTION, filt={"id": old_port_id})

    logger.debug('removing orphaned peripheral persist entry "%s"', old_id)
    await persist.remove("peripherals", filt={"id": old_id})


async def init() -> None:
    logger.debug("loading static peripherals")
    for peripheral_args in settings.peripherals:
        try:
            await add(peripheral_args, static=True, persisted_data=False)
        except Exception:
            logger.exception("failed to load peripheral %s", peripheral_args.get("driver"))

    logger.debug("loading dynamic peripherals")
    for peripheral_args in await persist.query("peripherals"):
        try:
            await add(peripheral_args, persisted_data=False)
        except Exception:
            logger.exception("failed to load peripheral %s", peripheral_args.get("driver"))


async def cleanup() -> None:
    tasks = [asyncio.create_task(remove(p_id, persisted_data=False)) for p_id in _registered_peripherals]
    if tasks:
        await asyncio.wait(tasks)
