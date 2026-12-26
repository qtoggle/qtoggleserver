from qtoggleserver.core import api as core_api
from qtoggleserver.core.typing import GenericJSONDict
from qtoggleserver.utils.drivers import Profile

from .base import Event


class ProfileEvent(Event):
    """An event about a profile. Its type starts with the kind of what uses the profile, as in
    `peripheral-profile-add`."""

    REQUIRED_ACCESS = core_api.ACCESS_LEVEL_ADMIN

    def __init__(self, kind: str, profile: Profile, timestamp: float | None = None) -> None:
        self._profile: Profile = profile

        super().__init__(timestamp)
        self._type = f"{kind}-{self.TYPE}"

    def __str__(self) -> str:
        return f"{self._type}({self._profile.get_id()}) event"

    def get_profile(self) -> Profile:
        return self._profile

    async def make_params(self) -> GenericJSONDict:
        return self._profile.to_json()


class ProfileAdd(ProfileEvent):
    TYPE = "profile-add"


class ProfileRemove(ProfileEvent):
    TYPE = "profile-remove"

    async def make_params(self) -> GenericJSONDict:
        return {"id": self._profile.get_id()}


class ProfileUpdate(ProfileEvent):
    TYPE = "profile-update"

    def is_duplicate(self, event: Event) -> bool:
        return (
            isinstance(event, self.__class__)
            and event.get_type() == self.get_type()
            and event.get_profile().get_id() == self._profile.get_id()
        )
