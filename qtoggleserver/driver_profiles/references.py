"""Keeps the profiles of event handlers working when ports, slaves or peripherals are renamed."""

import logging

from qtoggleserver.core import events as core_events
from qtoggleserver.core import references as core_references
from qtoggleserver.core.events import handlers as event_handlers
from qtoggleserver.core.references import Renames

from .events import DriverProfileUpdate


logger = logging.getLogger(__name__)


async def _replace_in_profiles(renames: Renames) -> None:
    manager = event_handlers.manager
    async with manager.lock:
        for profile in list(manager.get_all_profiles()):
            params = manager.replace_references_in_params(profile, renames)
            if params == profile.get_params():
                continue

            try:
                profile = await manager.update_profile(profile.get_id(), {"params": params})
            except Exception:
                logger.exception("failed to replace references in %s", profile)
                continue
            await core_events.trigger(DriverProfileUpdate(manager.get_kind(), profile))


def init() -> None:
    core_references.add_handler(_replace_in_profiles)
