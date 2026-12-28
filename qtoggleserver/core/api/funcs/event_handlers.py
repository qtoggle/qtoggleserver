import asyncio
import logging

from qtoggleserver.core import api as core_api
from qtoggleserver.core import events as core_events
from qtoggleserver.core import ports as core_ports
from qtoggleserver.core.api import drivers as core_api_drivers
from qtoggleserver.core.api import schema as core_api_schema
from qtoggleserver.core.events import handlers as event_handlers
from qtoggleserver.core.typing import GenericJSONDict, GenericJSONList
from qtoggleserver.utils import json as json_utils


logger = logging.getLogger(__name__)

# What `Handler.to_json()` gives besides these, a client may send back, but it changes nothing
_FIELDS = ("id", "driver", "display_name", "enabled", "profile_id", "params")


def _to_args(params: GenericJSONDict) -> GenericJSONDict:
    return {"params": {}} | {k: v for k, v in params.items() if k in _FIELDS}


def _to_api_error(e: Exception) -> core_api.APIError:
    return core_api_drivers.to_api_error(e, duplicate_code="duplicate-event-handler")


def _get_handler(handler_id: str) -> core_events.Handler:
    handler = event_handlers.get(handler_id)
    if not handler:
        raise core_api.APIError(404, "no-such-event-handler")

    return handler


@core_api.api_call(core_api.ACCESS_LEVEL_ADMIN)
async def get_event_handlers(request: core_api.APIRequest) -> GenericJSONList:
    # Backups need the actual secrets, or restoring them on a new device would lose them
    hide_sensitive = request.query.get("secrets") != "true"

    return [h.to_json(hide_sensitive) for h in event_handlers.get_all()]


@core_api.api_call(core_api.ACCESS_LEVEL_ADMIN)
async def get_event_handler_drivers(request: core_api.APIRequest) -> GenericJSONList:
    return await event_handlers.get_drivers()


@core_api.api_call(core_api.ACCESS_LEVEL_ADMIN)
@core_api_drivers.with_lock(event_handlers.manager)
async def post_event_handlers(request: core_api.APIRequest, params: GenericJSONDict) -> GenericJSONDict:
    core_api_schema.validate(params, core_api_schema.POST_EVENT_HANDLERS)

    # The secrets of a copy come hidden, as clients only know them so
    stored_params = {}
    if "copy_of" in params:
        stored_params = event_handlers.get_merged_params(_get_handler(params["copy_of"]))
    try:
        args = event_handlers.restore_hidden_params(_to_args(params), stored_params)
        event_handlers.check_params(args)
        handler = await event_handlers.add(args)
    except Exception as e:
        raise _to_api_error(e)

    await core_events.trigger(core_events.HandlerAdd(handler))

    return handler.to_json()


@core_api.api_call(core_api.ACCESS_LEVEL_ADMIN)
@core_api_drivers.with_lock(event_handlers.manager)
async def patch_event_handler(
    request: core_api.APIRequest, handler_id: str, params: GenericJSONDict
) -> GenericJSONDict:
    core_api_schema.validate(params, core_api_schema.PATCH_EVENT_HANDLER)

    handler = _get_handler(handler_id)
    if params.get("id", handler_id) != handler_id:
        raise core_api.APIError(400, "invalid-field", field="id")

    old_args = handler.to_persisted() | {"id": handler_id, "profile_id": handler.get_profile_id()}
    args = old_args | {k: v for k, v in params.items() if k in _FIELDS}
    try:
        # Clients send back secrets as they got them, hidden. They may also take over those of the profile.
        if "params" in params:
            args = event_handlers.restore_hidden_params(args, event_handlers.get_merged_params(handler))

        # Unchanged params may be wrong since an upgrade of the driver
        if any(not json_utils.equals(args[f], old_args[f]) for f in ("driver", "profile_id", "params")):
            event_handlers.check_params(args)

        if json_utils.equals(args | {"display_name": old_args["display_name"]}, old_args):
            handler.set_display_name(args["display_name"])
            await event_handlers.update(handler)
            await event_handlers.trigger_update(handler)
        else:
            handler = await event_handlers.rebuild(handler, args)
    except Exception as e:
        raise _to_api_error(e)

    return handler.to_json()


@core_api.api_call(core_api.ACCESS_LEVEL_ADMIN)
@core_api_drivers.with_lock(event_handlers.manager)
async def delete_event_handler(request: core_api.APIRequest, handler_id: str) -> None:
    handler = _get_handler(handler_id)
    await event_handlers.remove(handler_id)

    await core_events.trigger(core_events.HandlerRemove(handler))


@core_api.api_call(core_api.ACCESS_LEVEL_ADMIN)
async def post_event_handler_test(request: core_api.APIRequest, handler_id: str, params: GenericJSONDict) -> None:
    core_api_schema.validate(params, core_api_schema.POST_EVENT_HANDLER_TEST)

    handler = _get_handler(handler_id)
    if not handler.is_testable():
        raise core_api.APIError(400, "event-handler-not-testable")
    if not handler.is_enabled():
        raise core_api.APIError(400, "event-handler-disabled")

    port = core_ports.get(params["port"])
    if port is None:
        raise core_api.APIError(400, "invalid-field", field="port")

    value = params["value"]
    is_boolean = port.get_type() == core_ports.TYPE_BOOLEAN
    if isinstance(value, bool) != is_boolean:
        raise core_api.APIError(400, "invalid-field", field="value")

    # Only the handler gets the event. The port keeps its value, and nobody else is told.
    old_value = not value if is_boolean else port.get_last_value()
    event = core_events.ValueChange(old_value, port.adapt_value_type(value), port)
    await event.init_params()
    try:
        await handler.test(event)
    except Exception as e:
        handler.error("test failed", exc_info=True)
        raise core_api.APIError(502, "event-handler-error", message=str(e) or type(e).__name__) from e


@core_api.api_call(core_api.ACCESS_LEVEL_ADMIN)
@core_api_drivers.with_lock(event_handlers.manager)
async def put_event_handlers(request: core_api.APIRequest, params: GenericJSONList) -> None:
    core_api_schema.validate(params, core_api_schema.PUT_EVENT_HANDLERS)

    logger.debug("restoring event handlers")

    old_handlers = {h.get_id(): h for h in event_handlers.get_all()}
    await asyncio.gather(*(event_handlers.remove(id_) for id_ in old_handlers))
    for handler in old_handlers.values():
        await core_events.trigger(core_events.HandlerRemove(handler))

    for args in params:
        try:
            # A backup may have hidden secrets, which only this device still knows
            old_handler = old_handlers.get(args.get("id"))
            stored_params = old_handler.get_params() if old_handler else {}
            handler = await event_handlers.restore(_to_args(args), stored_params)
        except Exception:
            logger.exception('failed to restore event handler "%s"', args.get("id") or args["driver"])
            continue
        await core_events.trigger(core_events.HandlerAdd(handler))
