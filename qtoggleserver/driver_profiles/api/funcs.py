"""The calls for the profiles of any kind of configurable drivers. `manager` tells which kind."""

import logging

from qtoggleserver.core import api as core_api
from qtoggleserver.core import events as core_events
from qtoggleserver.core.api import schema as core_api_schema
from qtoggleserver.core.typing import GenericJSONDict, GenericJSONList
from qtoggleserver.driver_profiles import events as driver_profiles_events
from qtoggleserver.utils import drivers_api as drivers_api_utils
from qtoggleserver.utils.drivers import DriverManager, DriverProfile, DriverProfileInUse

from . import schema as api_schema


logger = logging.getLogger(__name__)

# What `DriverProfile.to_json()` gives besides these, a client may send back, but it changes nothing
_FIELDS = ("id", "driver", "display_name", "params")


def _to_args(params: GenericJSONDict) -> GenericJSONDict:
    return {k: v for k, v in params.items() if k in _FIELDS}


def _to_api_error(e: Exception) -> core_api.APIError:
    if isinstance(e, DriverProfileInUse):
        # The field tells which param some of the instances can't do without, or can't take
        cause = {"field": drivers_api_utils.get_param_field(e.cause)} if e.cause else {}
        return core_api.APIError(400, "profile-in-use", instances=[i.get_id() for i in e.instances], **cause)

    return drivers_api_utils.to_api_error(e, duplicate_code="duplicate-profile")


def _get_profile(manager: DriverManager, profile_id: str) -> DriverProfile:
    profile = manager.get_profile(profile_id)
    if not profile:
        raise core_api.APIError(404, "no-such-profile")

    return profile


@core_api.api_call(core_api.ACCESS_LEVEL_ADMIN)
async def get_driver_profiles(request: core_api.APIRequest, manager: DriverManager) -> GenericJSONList:
    # Backups need the actual secrets, or restoring them on a new device would lose them
    hide_sensitive = request.query.get("secrets") != "true"

    return [p.to_json(hide_sensitive) for p in manager.get_all_profiles()]


@core_api.api_call(core_api.ACCESS_LEVEL_ADMIN)
@drivers_api_utils.with_lock()
async def post_driver_profiles(
    request: core_api.APIRequest, manager: DriverManager, params: GenericJSONDict
) -> GenericJSONDict:
    core_api_schema.validate(params, api_schema.POST_DRIVER_PROFILES)

    # The secrets of a copy come hidden, as clients only know them so
    stored_params = {}
    if "copy_of" in params:
        stored_params = _get_profile(manager, params["copy_of"]).get_params()
    elif "copy_of_instance" in params:
        instance = manager.get(params["copy_of_instance"])
        if not instance:
            raise core_api.APIError(400, "invalid-field", field="copy_of_instance")
        stored_params = instance.get_params()

    try:
        args = manager.restore_hidden_params({"params": {}} | _to_args(params), stored_params)
        profile = await manager.add_profile(args)
    except Exception as e:
        raise _to_api_error(e)

    await core_events.trigger(driver_profiles_events.DriverProfileAdd(manager.get_kind(), profile))

    return profile.to_json()


@core_api.api_call(core_api.ACCESS_LEVEL_ADMIN)
@drivers_api_utils.with_lock()
async def patch_driver_profile(
    request: core_api.APIRequest, manager: DriverManager, profile_id: str, params: GenericJSONDict
) -> GenericJSONDict:
    core_api_schema.validate(params, api_schema.PATCH_DRIVER_PROFILE)

    profile = _get_profile(manager, profile_id)
    for field, value in (("id", profile_id), ("driver", profile.get_driver())):
        if params.get(field, value) != value:
            raise core_api.APIError(400, "invalid-field", field=field)

    try:
        profile = await manager.update_profile(profile_id, _to_args(params))
    except Exception as e:
        raise _to_api_error(e)

    await core_events.trigger(driver_profiles_events.DriverProfileUpdate(manager.get_kind(), profile))

    return profile.to_json()


@core_api.api_call(core_api.ACCESS_LEVEL_ADMIN)
@drivers_api_utils.with_lock()
async def delete_driver_profile(request: core_api.APIRequest, manager: DriverManager, profile_id: str) -> None:
    profile = _get_profile(manager, profile_id)
    try:
        await manager.remove_profile(profile_id)
    except Exception as e:
        raise _to_api_error(e)

    await core_events.trigger(driver_profiles_events.DriverProfileRemove(manager.get_kind(), profile))


@core_api.api_call(core_api.ACCESS_LEVEL_ADMIN)
async def get_matching_instances(request: core_api.APIRequest, manager: DriverManager, profile_id: str) -> list[str]:
    """Clients can't compare the secrets themselves, as they only know them hidden."""

    _get_profile(manager, profile_id)

    return [i.get_id() for i in manager.get_matching_instances(profile_id)]


@core_api.api_call(core_api.ACCESS_LEVEL_ADMIN)
@drivers_api_utils.with_lock()
async def post_matching_instances(
    request: core_api.APIRequest, manager: DriverManager, profile_id: str, params: list[str]
) -> None:
    """Make the given instances use the profile, if all of them match it."""

    core_api_schema.validate(params, api_schema.POST_MATCHING_INSTANCES)

    _get_profile(manager, profile_id)
    matching = {i.get_id(): i for i in manager.get_matching_instances(profile_id)}
    if others := [id_ for id_ in params if id_ not in matching]:
        raise core_api.APIError(400, "instances-not-matching", instances=others)

    await manager.use_profile(profile_id, [matching[id_] for id_ in dict.fromkeys(params)])


@core_api.api_call(core_api.ACCESS_LEVEL_ADMIN)
@drivers_api_utils.with_lock()
async def put_driver_profiles(request: core_api.APIRequest, manager: DriverManager, params: GenericJSONList) -> None:
    core_api_schema.validate(params, api_schema.PUT_DRIVER_PROFILES)

    logger.debug("restoring %s profiles", manager.get_kind())

    old_profiles = list(manager.get_all_profiles())
    await manager.restore_profiles([_to_args(args) for args in params])

    for profile in old_profiles:
        await core_events.trigger(driver_profiles_events.DriverProfileRemove(manager.get_kind(), profile))
    for profile in manager.get_all_profiles():
        await core_events.trigger(driver_profiles_events.DriverProfileAdd(manager.get_kind(), profile))
