import asyncio
import logging

from typing import Any

from qtoggleserver.utils.drivers import DriverManager, DuplicateDriverID

from .base import Event, Handler


logger = logging.getLogger(__name__)

# All handlers: the server's own ones and those that users add
_handlers: list[Handler] = []
_enabled: bool = True


def enable() -> None:
    global _enabled

    logger.debug("enabling event handling")
    _enabled = True


def disable() -> None:
    global _enabled

    logger.debug("disabling event handling")
    _enabled = False


def register_handler(handler: Handler) -> None:
    _handlers.append(handler)


async def trigger(event: Event) -> None:
    if not _enabled:
        return

    logger.debug("%s triggered", event)

    await event.init_params()

    for handler in _handlers.copy():  # it may change in the meantime
        if handler.is_enabled():
            await handler.dispatch_event(event)


class HandlerManager(DriverManager[Handler]):
    """Creates, saves and loads the handlers that users add. The server's own ones are only in `_handlers`."""

    def create_instance(self, driver_class: type[Handler], args: dict[str, Any]) -> Handler:
        # Checked before creating it, since handlers may open connections as soon as they are created
        id_ = args.get("id")
        if self.get(id_):
            raise DuplicateDriverID(f"event handler {id_} already exists")

        return super().create_instance(driver_class, args)

    async def init_instance(self, handler: Handler) -> None:
        register_handler(handler)
        if not handler.is_enabled():
            await handler.stop()  # what its constructor may have started

    async def cleanup_instance(self, handler: Handler) -> None:
        if handler.is_enabled():
            await handler.stop()
        _handlers.remove(handler)


_manager = HandlerManager("event_handlers", entry_point_group="qtoggleserver.event_handlers")

init = _manager.load


async def cleanup() -> None:
    await _manager.cleanup()
    await asyncio.gather(*(handler.stop() for handler in _handlers))
    _handlers.clear()
