import asyncio
import logging
import re

from typing import Any

from qtoggleserver.conf import settings
from qtoggleserver.lib.filter_migration import convert_filter
from qtoggleserver.utils.drivers import ID_PATTERN, DriverManager, UnavailableMixin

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
            handler.dispatch_event(event)


class UnavailableHandler(UnavailableMixin, Handler):
    async def handle_event(self, event: Event) -> None:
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

    async def rebuild(self, handler: Handler, args: dict[str, Any]) -> Handler:
        handler = await super().rebuild(handler, args)
        await trigger(HandlerUpdate(handler))

        return handler

    async def load(self) -> None:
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


_manager = HandlerManager("event_handlers", entry_point_group="qtoggleserver.event_handlers")

get_all = _manager.get_all
get = _manager.get
get_drivers = _manager.get_drivers
add = _manager.add
restore = _manager.restore
check_params = _manager.check_params
restore_hidden_params = _manager.restore_hidden_params
remove = _manager.remove
update = _manager.update
rebuild = _manager.rebuild
init = _manager.load


async def cleanup() -> None:
    await _manager.cleanup()
    await asyncio.gather(*(handler.stop() for handler in _handlers))
    _handlers.clear()
