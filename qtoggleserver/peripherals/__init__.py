import logging
import re

from typing import Any

from qtoggleserver import persist
from qtoggleserver.conf import settings
from qtoggleserver.core.ports import BasePort
from qtoggleserver.utils.drivers import DriverManager, UnavailableMixin

from .exceptions import InvalidPeripheralName
from .peripheral import NAME_PATTERN, Peripheral
from .peripheralport import PeripheralPort


__all__ = ["Peripheral", "PeripheralPort"]


logger = logging.getLogger(__name__)


class UnavailablePeripheral(UnavailableMixin, Peripheral):
    async def make_port_args(self) -> list[dict[str, Any] | type[PeripheralPort]]:
        return []

    async def enable(self) -> None:
        pass


class PeripheralManager(DriverManager[Peripheral]):
    UNAVAILABLE_CLASS = UnavailablePeripheral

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
        await self.import_config(Peripheral, settings.peripherals)
        await super().load()

    def convert_config_args(self, args: dict[str, Any]) -> dict[str, Any]:
        return args | {"id": args.get("name")}


_manager = PeripheralManager("peripherals", entry_point_group="qtoggleserver.peripherals")

get_all = _manager.get_all
get = _manager.get
get_drivers = _manager.get_drivers
add = _manager.add
restore = _manager.restore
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
