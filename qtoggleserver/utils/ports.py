import logging

from collections.abc import Iterable
from typing import Self

from qtoggleserver.core import events as core_events
from qtoggleserver.core import ports as core_ports
from qtoggleserver.core.typing import GenericJSONDict


logger = logging.getLogger(__name__)


class PortReplaceEvents:
    """Sends the events about ports that are removed and loaded again, maybe under new ids. Both must happen without
    events of their own."""

    def __init__(self, ports: dict[str, core_ports.BasePort], known: dict[str, GenericJSONDict]) -> None:
        self._ports: dict[str, core_ports.BasePort] = ports  # the old ones that no event has told about yet
        self._known: dict[str, GenericJSONDict] = known  # what consumers know about the ports
        self._old_ids: dict[str, str] = {}  # by new id

    @classmethod
    async def remember(cls, ports: Iterable[core_ports.BasePort]) -> Self:
        """Call it before the ports are removed, as long as their attributes are right."""

        ports = {port.get_id(): port for port in ports}
        known = {}
        for id_, port in ports.items():
            try:
                known[id_] = await cls._get_known(port)
            except Exception:
                logger.exception("failed to get attributes of %s", port)

        return cls(ports, known)

    @staticmethod
    async def _get_known(port: core_ports.BasePort) -> GenericJSONDict:
        # Consumers aren't told about each read, and the id is what the rename is about
        return {n: v for n, v in (await port.to_json()).items() if n not in ("id", "last_read")}

    async def trigger_removed(self, new_ids: dict[str, str]) -> None:
        """Send `port-remove` for the ports that don't get a new id. Call it once the data of the others has moved;
        `new_ids` may include ports that weren't loaded."""

        new_ids = {o: n for o, n in new_ids.items() if o != n}
        if not new_ids.keys() & new_ids.values():  # consumers can't tell apart two ports that had the same id
            self._old_ids = {n: o for o, n in new_ids.items()}

        await self._trigger_not_renamed()

    async def trigger_loaded(self, port: core_ports.BasePort) -> None:
        """Send `port-rename` for a port that has loaded under a new id, then `port-update` if more has changed. Any
        other port gets a `port-add`."""

        new_id = port.get_id()
        old_id = self._old_ids.pop(new_id, None)
        if old_id is None:
            await port.trigger_add()
            return

        was_loaded = self._ports.pop(old_id, None) is not None
        await core_events.trigger(core_events.PortRename(old_id, new_id))
        if not was_loaded:
            await port.trigger_add()
        elif await self._get_known(port) != self._known.get(old_id):
            await port.trigger_update()

    async def trigger_not_loaded(self) -> None:
        """Send `port-rename`, then `port-remove`, for the ports that haven't loaded under their new ids. Without new
        ids, send just `port-remove`."""

        await self._trigger_not_renamed()

        for new_id, old_id in list(self._old_ids.items()):
            if core_ports.get(new_id):  # still loading
                continue

            del self._old_ids[new_id]
            await core_events.trigger(core_events.PortRename(old_id, new_id))
            if port := self._ports.pop(old_id, None):
                # Events that are still waiting to be handled need the port with its old id
                await port.copy_with_id(new_id).trigger_remove(permanent=False)

    async def _trigger_not_renamed(self) -> None:
        for id_ in [i for i in self._ports if i not in self._old_ids.values()]:
            await self._ports.pop(id_).trigger_remove(permanent=False)
