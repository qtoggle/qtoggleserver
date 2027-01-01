import asyncio
import logging
import re

from typing import Any

from qtoggleserver.conf import settings
from qtoggleserver.core import references as core_references
from qtoggleserver.core.drivers import ID_PATTERN, DriverManager, DriverProfile, UnavailableMixin
from qtoggleserver.core.references import Renames
from qtoggleserver.lib.filter_migration import convert_filter

from .base import Event, Handler
from .handler import HandlerUpdate


logger = logging.getLogger(__name__)

# All handlers: the server's own ones and those that users add
_handlers: list[Handler] = []
_paused: bool = False


def pause() -> None:
    """Drop all events that are triggered from now on, until `resume()`."""

    global _paused

    logger.debug("pausing event handling")
    _paused = True


def resume() -> None:
    global _paused

    logger.debug("resuming event handling")
    _paused = False


def register_handler(handler: Handler) -> None:
    _handlers.append(handler)


async def trigger(event: Event) -> None:
    if _paused:
        return

    logger.debug("%s triggered", event)

    await event.init_params()

    for handler in _handlers:
        if handler.is_enabled():
            handler.handle_event(event)


class UnavailableHandler(UnavailableMixin, Handler):
    async def process_event(self, event: Event) -> None:
        pass


class HandlerManager(DriverManager[Handler]):
    """Creates, saves and loads the handlers that users add. The server's own ones are only in `_handlers`."""

    UNAVAILABLE_CLASS = UnavailableHandler

    async def init_instance(self, handler: Handler) -> None:
        if handler.is_enabled():
            try:
                await handler.prepare()
            except Exception:
                handler.error("failed to prepare", exc_info=True)

        register_handler(handler)
        if not handler.is_enabled():
            await handler.stop()  # what its constructor may have started

    async def cleanup_instance(self, handler: Handler) -> None:
        if handler.is_enabled():
            await handler.stop()
        _handlers.remove(handler)

    async def trigger_update(self, handler: Handler) -> None:
        await trigger(HandlerUpdate(handler))

    async def replace_references(self, renames: Renames) -> None:
        """Replace old names in the params of the handlers. Those that come from profiles aren't their own."""

        async with self.lock:
            for handler in list(self.get_all()):
                params = self.replace_references_in_params(handler, renames)
                if params == handler.get_params():
                    continue

                # Unlike `rebuild()`, this keeps the new params even if the handler can't run now
                args = handler.to_persisted() | {"id": handler.get_id(), "params": params}
                await self.remove(handler.get_id(), persisted_data=False)
                await self.trigger_update(await self.add_or_keep(args))

    def replace_references_in_params(self, owner: Handler | DriverProfile, renames: Renames) -> dict[str, Any]:
        """Return the params of a handler or of a profile, with old names replaced."""

        params = owner.get_params()
        try:
            return self.load_driver(owner.get_driver()).replace_references(params, renames)
        except Exception as e:
            logger.warning("failed to replace references in the params of %s: %s", owner, e)
            return params

    async def load(self) -> None:
        core_references.add_handler(self.replace_references)

        # COMPAT: for config files of servers < 0.42, along with `convert_config_args()`
        await self.import_config(Handler, settings.event_handlers)
        await super().load()

    def convert_config_args(self, args: dict[str, Any]) -> dict[str, Any]:
        fields, params = Handler.split_args(args)
        if isinstance(params.get("filter"), dict):
            params["filter"] = convert_filter(params["filter"])

        # Names were only used in logs, so they could be any text, and the same for several handlers
        name = params.pop("name", None)
        id_ = None
        if name:
            unique = sum(entry.get("name") == name for entry in settings.event_handlers) == 1
            if unique and re.match(ID_PATTERN, name):
                id_ = name
            else:
                fields.setdefault("display_name", name)

        return {"id": id_, "driver": args["driver"], "params": params} | fields


manager = HandlerManager("event-handler", entry_point_group="qtoggleserver.event_handlers")

get_all = manager.get_all
get = manager.get
get_drivers = manager.get_drivers
add = manager.add
restore = manager.restore
check_params = manager.check_params
get_merged_params = manager.get_merged_params
restore_hidden_params = manager.restore_hidden_params
remove = manager.remove
update = manager.update
rebuild = manager.rebuild
trigger_update = manager.trigger_update
init = manager.load


async def cleanup() -> None:
    await manager.cleanup()
    await asyncio.gather(*(handler.stop() for handler in _handlers))
    _handlers.clear()
