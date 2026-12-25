import asyncio
import logging

from typing import Any

from qtoggleserver.utils.drivers import DriverManager, DuplicateDriverID

from .base import Event, Handler


logger = logging.getLogger(__name__)

# How long to wait for a handler that is being stopped to finish with its events, in seconds
_STOP_TIMEOUT = 10

# The handlers that get events, each with the tasks of the events that it is working on
_registered_handlers: dict[Handler, set[asyncio.Task]] = {}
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
    _registered_handlers[handler] = set()


async def _stop_handler(handler: Handler) -> None:
    """Give a handler no more events, let it finish with those that it is working on, then clean it up."""

    tasks = _registered_handlers.pop(handler, None)
    if tasks:
        _, pending = await asyncio.wait(tasks, timeout=_STOP_TIMEOUT)
        if pending:
            logger.warning("%s is still working on %d events, not waiting for it any longer", handler, len(pending))

    try:
        await handler.cleanup()
    except Exception:
        logger.exception("failed to clean up %s", handler)


async def trigger(event: Event) -> None:
    if not _enabled:
        return

    logger.debug("%s triggered", event)

    await event.init_params()

    for handler in list(_registered_handlers):
        tasks = _registered_handlers.get(handler)
        if tasks is None:  # stopped while another one was handling the event
            continue

        if handler.is_fire_and_forget():
            task = asyncio.create_task(handler.handle_event(event))
            task.add_done_callback(tasks.discard)
            tasks.add(task)
        else:
            # Synchronously call non-fire-and-forget handlers, shielding the loop from any exception
            try:
                await handler.handle_event(event)
            except Exception:
                logger.exception("event handling failed")


class HandlerManager(DriverManager[Handler]):
    """Manages the handlers that users add. The server's own ones are only registered."""

    def create_instance(self, driver_class: type[Handler], args: dict[str, Any]) -> Handler:
        # Checked before creating it, since handlers may open connections as soon as they are created
        id_ = args.get("id")
        if self.get(id_):
            raise DuplicateDriverID(f"event handler {id_} already exists")

        return super().create_instance(driver_class, args)

    async def init_instance(self, handler: Handler) -> None:
        if handler.is_enabled():
            register_handler(handler)
        else:
            await _stop_handler(handler)

    async def cleanup_instance(self, handler: Handler) -> None:
        if handler.is_enabled():  # otherwise it has been stopped from the beginning
            await _stop_handler(handler)


_manager = HandlerManager("event_handlers", entry_point_group="qtoggleserver.event_handlers")

init = _manager.load


async def cleanup() -> None:
    await _manager.cleanup()
    await asyncio.gather(*(_stop_handler(handler) for handler in list(_registered_handlers)))
