from .base import Event, Handler, ImmediateHandler, InvalidEventParam, find_class
from .device import DeviceEvent, DeviceUpdate, FullUpdate
from .handler import HandlerAdd, HandlerRemove, HandlerUpdate
from .handlers import cleanup as cleanup_handlers
from .handlers import init as init_handlers
from .handlers import pause, register_handler, resume, trigger
from .port import PortAdd, PortEvent, PortRemove, PortUpdate, ValueChange


__all__ = [
    "DeviceEvent",
    "DeviceUpdate",
    "Event",
    "FullUpdate",
    "Handler",
    "HandlerAdd",
    "HandlerRemove",
    "HandlerUpdate",
    "ImmediateHandler",
    "InvalidEventParam",
    "PortAdd",
    "PortEvent",
    "PortRemove",
    "PortUpdate",
    "ValueChange",
    "find_class",
    "pause",
    "register_handler",
    "resume",
]


async def trigger_full_update() -> None:
    await trigger(FullUpdate())


async def init() -> None:
    await init_handlers()


async def cleanup() -> None:
    await cleanup_handlers()
