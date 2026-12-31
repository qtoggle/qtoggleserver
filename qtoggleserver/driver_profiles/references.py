"""Keeps the profiles of event handlers working when ports are renamed."""

import logging

from qtoggleserver.core import events as core_events
from qtoggleserver.core import ports as core_ports
from qtoggleserver.core.events import handlers as event_handlers

from .events import DriverProfileUpdate


logger = logging.getLogger(__name__)


async def _rename_in_profiles(new_ids: dict[str, str]) -> None:
    manager = event_handlers.manager
    async with manager.lock:
        for profile in list(manager.get_all_profiles()):
            params = manager.rename_ports_in_params(profile, new_ids)
            if params == profile.get_params():
                continue

            try:
                profile = await manager.update_profile(profile.get_id(), {"params": params})
            except Exception:
                logger.exception("failed to replace the ids of renamed ports in %s", profile)
                continue
            await core_events.trigger(DriverProfileUpdate(manager.get_kind(), profile))


def init() -> None:
    core_ports.add_rename_handler(_rename_in_profiles)
