from qtoggleserver.core import api as core_api
from qtoggleserver.core import events as core_events
from qtoggleserver.core.typing import GenericJSONDict

from .peripheral import Peripheral


class PeripheralEvent(core_events.Event):
    def __init__(self, peripheral: Peripheral, timestamp: float | None = None) -> None:
        self._peripheral = peripheral

        super().__init__(timestamp)

    def __str__(self) -> str:
        return f"{self._type}({self._peripheral.get_id()}) event"

    def get_peripheral(self) -> Peripheral:
        return self._peripheral


class PeripheralAdd(PeripheralEvent):
    REQUIRED_ACCESS = core_api.ACCESS_LEVEL_ADMIN
    TYPE = "peripheral-add"

    async def make_params(self) -> GenericJSONDict:
        return self.get_peripheral().to_json()


class PeripheralRemove(PeripheralEvent):
    REQUIRED_ACCESS = core_api.ACCESS_LEVEL_ADMIN
    TYPE = "peripheral-remove"

    async def make_params(self) -> GenericJSONDict:
        return {"id": self.get_peripheral().get_id()}


class PeripheralUpdate(PeripheralEvent):
    REQUIRED_ACCESS = core_api.ACCESS_LEVEL_ADMIN
    TYPE = "peripheral-update"

    def __init__(self, peripheral: Peripheral, timestamp: float | None = None, old_id: str | None = None) -> None:
        self._old_id: str | None = old_id

        super().__init__(peripheral, timestamp)

    async def make_params(self) -> GenericJSONDict:
        params = self.get_peripheral().to_json()
        if self._old_id:
            params["old_id"] = self._old_id

        return params

    def get_old_id(self) -> str | None:
        return self._old_id

    def is_duplicate(self, event: core_events.Event) -> bool:
        if not isinstance(event, self.__class__) or event.get_peripheral() != self.get_peripheral():
            return False

        return event.get_old_id() in (None, self._old_id)  # otherwise consumers would miss the rename
