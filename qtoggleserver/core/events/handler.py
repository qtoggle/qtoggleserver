from qtoggleserver.core import api as core_api
from qtoggleserver.core.typing import GenericJSONDict

from .base import Event, Handler


class HandlerEvent(Event):
    """An event about an event handler that users can change."""

    REQUIRED_ACCESS = core_api.ACCESS_LEVEL_ADMIN

    def __init__(self, handler: Handler, timestamp: float | None = None) -> None:
        self._handler: Handler = handler

        super().__init__(timestamp)

    def __str__(self) -> str:
        return f"{self._type}({self._handler.get_id()}) event"

    def get_handler(self) -> Handler:
        return self._handler


class HandlerAdd(HandlerEvent):
    TYPE = "event-handler-add"

    async def make_params(self) -> GenericJSONDict:
        return self.get_handler().to_json()


class HandlerRemove(HandlerEvent):
    TYPE = "event-handler-remove"

    async def make_params(self) -> GenericJSONDict:
        return {"id": self.get_handler().get_id()}


class HandlerUpdate(HandlerEvent):
    TYPE = "event-handler-update"

    async def make_params(self) -> GenericJSONDict:
        return self.get_handler().to_json()

    def is_duplicate(self, event: Event) -> bool:
        return isinstance(event, self.__class__) and event.get_handler().get_id() == self.get_handler().get_id()
