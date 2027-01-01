"""Keeps whatever refers to ports working when they are renamed. Each part of the server that keeps port ids, such as
expressions or the dashboard, adds a handler that replaces them."""

import logging

from collections.abc import Awaitable, Callable
from dataclasses import dataclass


@dataclass(frozen=True)
class Renames:
    """What has been renamed: new names by old ones."""

    port_ids: dict[str, str]


type Handler = Callable[[Renames], Awaitable[None]]

logger = logging.getLogger(__name__)

_handlers: list[Handler] = []


def add_handler(handler: Handler) -> None:
    if handler not in _handlers:
        _handlers.append(handler)


async def replace(renames: Renames) -> None:
    """Call all handlers. The ports have their new ids by then, even if some reference to them can't be replaced."""

    for handler in _handlers:
        try:
            await handler(renames)
        except Exception:
            logger.exception("failed to replace references")
