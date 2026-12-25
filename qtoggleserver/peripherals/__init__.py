import hashlib
import logging
import re

from typing import Any

from qtoggleserver import persist
from qtoggleserver.conf import settings
from qtoggleserver.core.ports import BasePort
from qtoggleserver.utils.drivers import DriverManager

from .exceptions import InvalidPeripheralName
from .peripheral import NAME_PATTERN, Peripheral
from .peripheralport import PeripheralPort


__all__ = ["Peripheral", "PeripheralPort"]


logger = logging.getLogger(__name__)

_CONFIG_IMPORTED_KEY = "peripherals_config_imported"


def _make_config_id(args: dict[str, Any]) -> str:
    """Derive the id of an unnamed peripheral from the config file. Importing it again must give the same one."""

    def reorder(d: dict) -> tuple:
        return tuple((k, reorder(v)) if isinstance(v, dict) else v for k, v in sorted(d.items()))

    driver = args["driver"]
    try:
        driver_class = PeripheralManager.load_driver(driver)
        driver = f"{driver_class.__module__}.{driver_class.__name__}"
    except Exception as e:
        logger.debug('using the path of driver "%s" as it is: %s', driver, e)  # its add-on may be missing for now

    _, params = Peripheral.split_args(args)
    to_hash = f"{driver}:None:{reorder(params)}"
    return f"{Peripheral.ID_PREFIX}_{hashlib.sha256(to_hash.encode()).hexdigest()[:8]}"


class PeripheralManager(DriverManager[Peripheral]):
    def create_instance(self, driver_class: type[Peripheral], args: dict[str, Any]) -> Peripheral:
        # Persisted data skips the API schema, so check the name here too
        name = args.get("name")
        if name:
            if not re.match(NAME_PATTERN, name):
                raise InvalidPeripheralName(f"Invalid peripheral name {name}")
            args = args | {"id": name}  # a peripheral goes by its name, if it has one

        return super().create_instance(driver_class, args)

    async def init_instance(self, p: Peripheral) -> None:
        p.debug("initializing")
        await p.handle_init()

    async def cleanup_instance(self, p: Peripheral) -> None:
        p.debug("cleaning up")
        await p.handle_cleanup()
        await p.stop_ports_update()

    async def load(self) -> None:
        if settings.peripherals:
            await self._import_from_config()

        await super().load()

    async def _import_from_config(self) -> None:
        """Save the peripherals of the config file, where older versions had them. This happens only once, so that
        those removed later don't come back."""

        if await persist.get_value(_CONFIG_IMPORTED_KEY):
            logger.warning("ignoring the peripherals in the config file, since they have already been imported")
            return

        records = {}
        for args in settings.peripherals:
            try:
                fields, params = Peripheral.split_args(args)
                id_ = fields.get("name") or _make_config_id(args)
                record = {"driver": args["driver"], "params": params} | fields
            except Exception:
                logger.exception("failed to import a peripheral from the config file")
                continue

            if id_ in records:
                logger.error('ignoring peripheral "%s", which is more than once in the config file', id_)
                continue
            records[id_] = record

        for id_, record in records.items():
            await persist.replace(self._persist_collection, id_, record)

        await persist.set_value(_CONFIG_IMPORTED_KEY, True)
        logger.info("imported %d peripherals from the config file, which can be removed from there", len(records))


_manager = PeripheralManager("peripherals", entry_point_group="qtoggleserver.peripherals")

get_all = _manager.get_all
get = _manager.get
get_drivers = _manager.get_drivers
add = _manager.add
check_params = _manager.check_params
restore_hidden_params = _manager.restore_hidden_params
remove = _manager.remove
update = _manager.update
replace = _manager.replace
init = _manager.load
cleanup = _manager.cleanup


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
    """Delete the old port data, once the new peripheral has been added (phase 2)."""

    for port in p.get_ports():
        old_port_id = port.get_id()
        initial_id = port.get_initial_id()
        new_port_id = f"{new_name}.{initial_id}" if new_name else initial_id

        if old_port_id == new_port_id:
            continue

        logger.debug('removing old port persisted data "%s"', old_port_id)
        await persist.remove(BasePort.PERSIST_COLLECTION, filt={"id": old_port_id})
