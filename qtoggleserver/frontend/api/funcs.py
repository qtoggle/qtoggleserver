import logging

from qtoggleserver import persist
from qtoggleserver.core import api as core_api
from qtoggleserver.core import events as core_events
from qtoggleserver.core.typing import GenericJSONDict, GenericJSONList

from ..events import DashboardUpdateEvent, FrontendSettingsUpdateEvent


logger = logging.getLogger(__name__)


@core_api.api_call(core_api.ACCESS_LEVEL_VIEWONLY)
async def get_panels(request: core_api.APIRequest) -> GenericJSONList:
    return await persist.get_value("dashboard_panels", default=[])


@core_api.api_call(core_api.ACCESS_LEVEL_ADMIN)
async def put_panels(request: core_api.APIRequest, params: GenericJSONList) -> None:
    # core_api.validate(panels, PANELS_SCHEMA)  TODO: validate against schema

    await persist.set_value("dashboard_panels", params)

    await core_events.trigger(DashboardUpdateEvent(request=request, panels=params))


@core_api.api_call(core_api.ACCESS_LEVEL_VIEWONLY)
async def get_prefs(request: core_api.APIRequest) -> GenericJSONDict:
    prefs = await persist.get("frontend_prefs", id_=request.username) or {}
    prefs.pop("id", None)

    return prefs


@core_api.api_call(core_api.ACCESS_LEVEL_VIEWONLY)
async def put_prefs(request: core_api.APIRequest, params: GenericJSONDict) -> None:
    await persist.replace("frontend_prefs", id_=request.username, record=params)


@core_api.api_call(core_api.ACCESS_LEVEL_VIEWONLY)
async def get_settings(request: core_api.APIRequest) -> GenericJSONDict:
    return await persist.get_value("frontend_settings", default={})


@core_api.api_call(core_api.ACCESS_LEVEL_ADMIN)
async def put_settings(request: core_api.APIRequest, params: GenericJSONDict) -> None:
    if not isinstance(params, dict):
        raise core_api.APIError(400, "invalid-request")

    await persist.set_value("frontend_settings", params)

    await core_events.trigger(FrontendSettingsUpdateEvent(request=request, settings=params))


@core_api.api_call(core_api.ACCESS_LEVEL_ADMIN)
async def get_frontend(request: core_api.APIRequest) -> GenericJSONDict:
    return {
        "prefs": sorted(await persist.query("frontend_prefs"), key=lambda p: p["id"]),
        "dashboard_panels": await persist.get_value("dashboard_panels"),
        "settings": await persist.get_value("frontend_settings", default={}),
    }


@core_api.api_call(core_api.ACCESS_LEVEL_ADMIN)
async def put_frontend(request: core_api.APIRequest, params: GenericJSONDict) -> None:
    # core_api.validate(panels, FRONTEND_SCHEMA)  TODO: validate against schema

    logger.debug("restoring frontend configuration")

    await persist.remove("frontend_prefs")

    prefs = params.get("prefs")
    if prefs:
        for p in prefs:
            logger.debug('restoring frontend prefs for username "%s"', p.get("id"))
            await persist.insert("frontend_prefs", p)

    dashboard_panels = params.get("dashboard_panels", [])
    logger.debug("restoring dashboard panels")
    await persist.set_value("dashboard_panels", dashboard_panels)

    # Don't supply a request to the DashboardUpdateEvent because the event isn't directly triggered by the current
    # session, but rather an indirect consequence of restoring the frontend settings. This ensures that the current user
    # will also benefit from an updated dashboard when he restores frontend from a backup.
    await core_events.trigger(DashboardUpdateEvent(panels=dashboard_panels))

    # Backups made before settings existed restore with no settings.
    settings = params.get("settings") or {}
    logger.debug("restoring frontend settings")
    await persist.set_value("frontend_settings", settings)
    await core_events.trigger(FrontendSettingsUpdateEvent(settings=settings))
