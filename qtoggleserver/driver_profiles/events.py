from qtoggleserver.core import api as core_api
from qtoggleserver.core import events as core_events
from qtoggleserver.core.typing import GenericJSONDict
from qtoggleserver.utils.drivers import DriverProfile


class DriverProfileEvent(core_events.Event):
    """An event about a profile. Its type starts with the kind of what uses the profile, as in
    `peripheral-profile-add`."""

    REQUIRED_ACCESS = core_api.ACCESS_LEVEL_ADMIN

    def __init__(self, kind: str, profile: DriverProfile, timestamp: float | None = None) -> None:
        self._profile: DriverProfile = profile

        super().__init__(timestamp)
        self._type = f"{kind}-{self.TYPE}"

    def __str__(self) -> str:
        return f"{self._type}({self._profile.get_id()}) event"

    def get_profile(self) -> DriverProfile:
        return self._profile

    async def make_params(self) -> GenericJSONDict:
        return self._profile.to_json()


class DriverProfileAdd(DriverProfileEvent):
    TYPE = "profile-add"


class DriverProfileRemove(DriverProfileEvent):
    TYPE = "profile-remove"

    async def make_params(self) -> GenericJSONDict:
        return {"id": self._profile.get_id()}


class DriverProfileUpdate(DriverProfileEvent):
    TYPE = "profile-update"

    def is_duplicate(self, event: core_events.Event) -> bool:
        return (
            isinstance(event, self.__class__)
            and event.get_type() == self.get_type()
            and event.get_profile().get_id() == self._profile.get_id()
        )
