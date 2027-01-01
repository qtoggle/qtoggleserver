import contextlib
import logging
import re

from typing import Any

from qtoggleserver import persist
from qtoggleserver.conf import settings
from qtoggleserver.core import port_prefixes
from qtoggleserver.core import ports as core_ports
from qtoggleserver.core import references as core_references
from qtoggleserver.core.drivers import DriverManager, UnavailableMixin
from qtoggleserver.core.references import Renames
from qtoggleserver.utils.ports import PortReplaceEvents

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
        # The driver may have added ports until now
        await p.cleanup_ports(persisted_data=False)

    async def rebuild(self, p: Peripheral, args: dict[str, Any]) -> Peripheral:
        """Its ports go away and come back. If only they fail, the new peripheral stays, but disabled."""

        # Only a rename changes the id
        new_name = args.get("name")
        new_port_ids = {}
        if (p.get_name() or None) != (new_name or None):
            if new_name:
                port_prefixes.check(new_name)
            new_port_ids = await get_new_port_ids(p, new_name)

            logger.info('renaming peripheral "%s" to "%s"', p.get_name(), new_name)
            args = {k: v for k, v in args.items() if k != "id"}

        # Consumers are told about the ports once we know whether they come back
        replace_events = await PortReplaceEvents.remember(p.get_ports())
        await p.cleanup_ports(persisted_data=False, trigger_event=False)

        try:
            new_p = await self.replace(p.get_id(), args)
        except Exception:
            await replace_events.trigger_not_loaded()
            await self._init_restored_ports(p)
            raise

        new_p.take_over(p)
        if new_p.get_id() != p.get_id():
            new_p.set_old_id(p.get_id())

        try:
            await self._move_data_and_references(p.get_id(), new_p.get_id(), new_port_ids)
            replace_events.set_new_ids(new_port_ids)
            await replace_events.trigger_removed()
            await new_p.init_ports(refuse_duplicates=True, replace_events=replace_events)
        except Exception:
            logger.exception("failed to initialize ports for %s", new_p)
            new_p.set_force_enabled(False)
            await new_p.disable()
            await self.update(new_p)
            raise
        finally:
            await replace_events.trigger_not_loaded()
            await self.trigger_update(new_p)
            new_p.set_old_id(None)

        return new_p

    @staticmethod
    async def _move_data_and_references(id_: str, new_id: str, new_port_ids: dict[str, str]) -> None:
        """Do what a rename needs, once the new peripheral has replaced the old one. Without a rename, do nothing."""

        # Either may change without the other: a name may be the same as the old id, and there may be no ports
        new_port_ids = {o: n for o, n in new_port_ids.items() if o != n}
        peripheral_ids = {id_: new_id} if new_id != id_ else {}
        if not new_port_ids and not peripheral_ids:
            return

        moved_port_ids = {}
        try:
            await core_ports.move_port_data(new_port_ids)
            moved_port_ids = new_port_ids
        finally:
            # The peripheral has its new id, even if the data of its ports can't be moved
            await core_references.replace(Renames(port_ids=moved_port_ids, peripheral_ids=peripheral_ids))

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


async def get_new_port_ids(p: Peripheral, new_name: str | None) -> dict[str, str]:
    """Return the ids that the ports of a peripheral get with a new name, by their current ids. This includes ports that
    aren't loaded but have saved data. Raise `DuplicatePort` if a loaded port would get a taken id."""

    new_prefix = f"{new_name}." if new_name else ""
    new_ids = {port.get_id(): f"{new_prefix}{port.get_initial_id()}" for port in p.get_ports()}
    for new_id in new_ids.values():
        if core_ports.get(new_id) not in (None, *p.get_ports()):
            raise core_ports.DuplicatePort(new_id)

    name = p.get_name()
    if not name:
        if not new_ids:
            logger.warning("%s has no name and no loaded ports, so their saved data can't follow its new name", p)
        return new_ids

    for old_id in await core_ports.get_unloaded_ids(name):
        new_id = f"{new_prefix}{old_id[len(name) + 1 :]}"
        if core_ports.get(new_id) not in (None, *p.get_ports()) or new_id in new_ids.values():
            logger.warning("leaving the saved data of %s behind, since %s is taken", old_id, new_id)
            continue
        new_ids[old_id] = new_id

    return new_ids
