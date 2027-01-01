"""Keeps whatever refers to ports, slaves and peripherals working when they are renamed. Each part of the server that
keeps their ids and names, such as expressions or the dashboard, adds a handler that replaces them."""

import logging

from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field


@dataclass(frozen=True)
class Renames:
    """What has been renamed: new names by old ones."""

    port_ids: dict[str, str] = field(default_factory=dict)
    slave_names: dict[str, str] = field(default_factory=dict)
    peripheral_ids: dict[str, str] = field(default_factory=dict)


type Handler = Callable[[Renames], Awaitable[None]]

logger = logging.getLogger(__name__)

_handlers: list[Handler] = []


def add_handler(handler: Handler) -> None:
    if handler not in _handlers:
        _handlers.append(handler)


async def replace(renames: Renames) -> None:
    """Call all handlers, after the rename itself. It is there to stay, even if some references can't be replaced."""

    for handler in _handlers:
        try:
            await handler(renames)
        except Exception:
            logger.exception("failed to replace references")
