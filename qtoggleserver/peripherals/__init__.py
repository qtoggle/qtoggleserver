import contextlib
import logging
import re

from collections.abc import AsyncIterator
from typing import Any

from qtoggleserver import persist
from qtoggleserver.conf import settings
from qtoggleserver.core import port_prefixes
from qtoggleserver.core import ports as core_ports
from qtoggleserver.core.drivers import DriverManager, UnavailableMixin
from qtoggleserver.core.ports import BasePort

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


# COMPAT: new paths of port drivers from config files of servers < 0.44
_OLD_PORT_DRIVERS = {"qtoggleserver.drivers.ports.gpio.GPIO": "qtoggleserver.drivers.peripherals.gpio.GPIO"}


class PeripheralManager(DriverManager[Peripheral]):
    UNAVAILABLE_CLASS = UnavailablePeripheral

    def create_instance(self, driver_class: type[Peripheral], args: dict[str, Any]) -> Peripheral:
        # Persisted data skips the API schema, so check the name here too
        name = args.get("name")
        if name:
            if not re.match(NAME_PATTERN, name):
                raise InvalidPeripheralName(f"Invalid peripheral name {name}")
            args = args | {"id": name}  # a peripheral goes by its name, if it has one

            # Its ports are called `<name>.<port id>`; one that can't run has none, but users must still see it
            if driver_class is not self.UNAVAILABLE_CLASS:
                port_prefixes.check(name)

        p = super().create_instance(driver_class, args)
        if name:
            with contextlib.suppress(port_prefixes.PrefixInUse):
                port_prefixes.reserve(name)

        return p

    def release_instance(self, p: Peripheral) -> None:
        if name := p.get_name():
            port_prefixes.release(name)

    async def init_instance(self, p: Peripheral) -> None:
        p.debug("initializing")
        await p.handle_init()

    async def cleanup_instance(self, p: Peripheral) -> None:
        p.debug("cleaning up")
        await p.stop_updates()
        await p.handle_cleanup()

    async def rebuild(self, p: Peripheral, args: dict[str, Any]) -> Peripheral:
        """Its ports go away and come back. If only they fail, the new peripheral stays, but disabled."""

        # Only a rename changes the id
        new_name = args.get("name")
        renamed = (p.get_name() or None) != (new_name or None)
        if renamed:
            if new_name:
                port_prefixes.check(new_name)

            # The data of its ports would otherwise overwrite that of other ports
            for port in p.get_ports():
                new_port_id = make_port_id(port, new_name)
                if core_ports.get(new_port_id) not in (None, *p.get_ports()):
                    raise core_ports.DuplicatePort(new_port_id)

            logger.info('renaming peripheral "%s" to "%s"', p.get_name(), new_name)
            args = {k: v for k, v in args.items() if k != "id"}

        # Phase 1: Copy the port data to the new ids; the old data stays until the new peripheral is there
        ports_removed = False
        try:
            async with migrated_port_data(p, new_name):
                # Consumers are told about the removed ports once we know whether they come back
                await p.cleanup_ports(persisted_data=False, trigger_event=False)
                ports_removed = True
                new_p = await self.replace(p.get_id(), args)
        except Exception:
            if ports_removed:
                for port in p.get_ports():
                    await port.trigger_remove(permanent=False)
                await self._init_restored_ports(p)
            raise

        new_p.take_over(p)

        # The old peripheral is gone for good, so ports whose id changes won't come back
        for port in p.get_ports():
            await port.trigger_remove(permanent=port.get_id() != make_port_id(port, new_name))

        # Phase 2: The new peripheral replaces the old one even if its ports fail, so the old data must go
        if renamed:
            await cleanup_migration(p, new_name)

        try:
            await new_p.init_ports(refuse_duplicates=True)
        except Exception:
            logger.exception("failed to initialize ports for %s", new_p)
            new_p.set_force_enabled(False)
            await new_p.disable()
            await self.update(new_p)
            raise

        await self.trigger_update(new_p)

        return new_p

    async def trigger_update(self, p: Peripheral) -> None:
        await p.trigger_update()

    async def _init_restored_ports(self, p: Peripheral) -> None:
        """Bring back the ports of a peripheral that was put back, as a new instance, after a failed change."""

        id_ = p.get_id()
        old_p = self.get(id_)
        if not old_p:  # it couldn't be put back
            return

        old_p.take_over(p)
        try:
            await old_p.init_ports()
        except Exception:
            logger.critical('failed to restore ports of peripheral "%s"', id_, exc_info=True)

    async def load(self) -> None:
        # COMPAT: for config files of servers < 0.41 (peripherals, with `convert_config_args()`) and < 0.44 (ports)
        await self.import_config(Peripheral, settings.peripherals)
        await self._import_config_ports(settings.ports)
        await super().load()

    async def _import_config_ports(self, entries: list[dict[str, Any]]) -> None:
        """Save the ports of the config file, where older versions had them, as one peripheral for each driver. What
        fails, such as for a missing add-on, is tried again at the next start."""

        entries_by_driver: dict[str | None, list[dict[str, Any]]] = {}
        for entry in entries:
            driver = entry.get("driver")
            entries_by_driver.setdefault(_OLD_PORT_DRIVERS.get(driver, driver), []).append(entry)

        imported = await persist.get_value("ports_config_imported") or []
        for driver, driver_entries in entries_by_driver.items():
            if driver in imported:
                logger.warning("ignoring the ports of %s in the config file, already imported", driver)
                continue

            try:
                driver_class = self.load_driver(driver)
                if not issubclass(driver_class, Peripheral):
                    raise TypeError(f"{driver} is not a peripheral")
                params = await driver_class.convert_config_ports(driver_entries)
                driver_class.check_params(params)
            except Exception:
                logger.exception("failed to import the ports of %s from the config file", driver)
                continue

            id_ = self._make_config_id(Peripheral, driver, params)
            await persist.replace(self._persist_collection, id_, {"driver": driver, "params": params})
            imported = [*imported, driver]
            await persist.set_value("ports_config_imported", imported)
            logger.info("imported the ports of %s from the config file, which can be removed from there", driver)

    def convert_config_args(self, args: dict[str, Any]) -> dict[str, Any]:
        return args | {"id": args.get("name")}


manager = PeripheralManager("peripheral", entry_point_group="qtoggleserver.peripherals")

get_all = manager.get_all
get = manager.get
get_drivers = manager.get_drivers
register_driver = manager.register_driver
add = manager.add
restore = manager.restore
check_params = manager.check_params
get_merged_params = manager.get_merged_params
restore_hidden_params = manager.restore_hidden_params
remove = manager.remove
update = manager.update
rebuild = manager.rebuild
init = manager.load
cleanup = manager.cleanup


def make_port_id(port: PeripheralPort, name: str | None) -> str:
    """Return the id that a port has when its peripheral goes by `name`."""

    return f"{name}.{port.get_initial_id()}" if name else port.get_initial_id()


@contextlib.asynccontextmanager
async def migrated_port_data(p: Peripheral, new_name: str | None) -> AsyncIterator[None]:
    """Copy the port data of a peripheral that is about to be renamed to the new port ids (phase 1). If the rename fails
    inside the context, put back what was there; the old data stays until `cleanup_migration()`."""

    # Read everything first, since the new id of a port may be the old one of another
    copies = {}
    for port in p.get_ports():
        old_port_id = port.get_id()
        new_port_id = make_port_id(port, new_name)
        if old_port_id != new_port_id and (data := await persist.get(BasePort.PERSIST_COLLECTION, old_port_id)):
            logger.debug('copying port persisted data from "%s" to "%s"', old_port_id, new_port_id)
            copies[new_port_id] = dict(data, id=new_port_id)

    replaced = {}
    try:
        for port_id, data in copies.items():
            replaced[port_id] = await persist.get(BasePort.PERSIST_COLLECTION, port_id)
            await persist.replace(BasePort.PERSIST_COLLECTION, port_id, data)

        yield
    except BaseException:  # also when cancelled
        for port_id, data in replaced.items():
            try:
                if data:
                    await persist.replace(BasePort.PERSIST_COLLECTION, port_id, data)
                else:
                    await persist.remove(BasePort.PERSIST_COLLECTION, filt={"id": port_id})
            except Exception:
                logger.exception('failed to put back the persisted data of port "%s"', port_id)
        raise


async def cleanup_migration(p: Peripheral, new_name: str | None) -> None:
    """Delete the old port data, once the new peripheral has been added (phase 2)."""

    new_port_ids = {make_port_id(port, new_name) for port in p.get_ports()}
    for port in p.get_ports():
        old_port_id = port.get_id()
        if old_port_id in new_port_ids:
            continue

        logger.debug('removing old port persisted data "%s"', old_port_id)
        await persist.remove(BasePort.PERSIST_COLLECTION, filt={"id": old_port_id})
