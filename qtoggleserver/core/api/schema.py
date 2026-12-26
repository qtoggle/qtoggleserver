from collections.abc import Callable
from typing import Any

from qtoggleserver.core import attrdefs as core_attrdefs
from qtoggleserver.core import ports as core_ports
from qtoggleserver.core.typing import GenericJSONDict
from qtoggleserver.utils import json as json_utils
from qtoggleserver.utils.drivers import ID_PATTERN

from . import APIError


POST_RESET = {
    "type": "object",
    "properties": {"factory": {"type": "boolean"}},
    "additionalProperties": False,
}

PATCH_FIRMWARE = {
    "type": "object",
    "properties": {"version": {"type": "string", "maxLength": 256}, "url": {"type": "string", "maxLength": 256}},
    "additionalProperties": False,
    "anyOf": [{"required": ["version"]}, {"required": ["url"]}],
}

PUT_PORTS = {"type": "array", "items": {"type": "object"}, "additionalProperties": True}

PATCH_PORTS = {"type": "array", "items": {"type": "object"}, "additionalProperties": True}

POST_PORTS = {
    "type": "object",
    "properties": {
        "id": {"type": "string", "pattern": core_ports.ID_PATTERN, "not": {"enum": core_attrdefs.RESERVED_NAMES}},
        "type": {"enum": ["boolean", "number"]},
        "min": {"type": "number"},
        "max": {"type": "number"},
        "integer": {"type": "boolean"},
        "step": {"type": "number"},
        "choices": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "value": {"oneOf": [{"type": "boolean"}, {"type": "number"}]},
                    "display_name": {"type": "string", "maxLength": 64},
                },
                "required": ["value"],
                "additionalProperties": False,
            },
            "minItems": 2,
            "maxItems": 256,
        },
    },
    "additionalProperties": False,
    "required": ["id", "type"],
}

PATCH_PORT_SEQUENCE = {
    "type": "object",
    "properties": {
        "values": {
            "type": "array",
            "items": {"oneOf": [{"type": "boolean"}, {"type": "number"}]},
            "minItems": 0,
            "maxItems": 256,
        },
        "delays": {
            "type": "array",
            "items": {"type": "integer", "minimum": 0, "maximum": 60000},
            "minItems": 0,
            "maxItems": 256,
        },
        "repeat": {"type": "integer", "minimum": 0, "maximum": 65535},
    },
    "additionalProperties": False,
    "required": ["values", "delays", "repeat"],
}

PATCH_WEBHOOKS = {
    "type": "object",
    "properties": {
        "enabled": {"type": "boolean"},
        "scheme": {"enum": ["http", "https"]},
        "host": {"type": "string", "maxLength": 256},
        "port": {"type": "integer", "minimum": 1, "maximum": 65535},
        "path": {"type": "string", "maxLength": 256},
        "password": {"type": "string", "maxLength": 32},
        "password_hash": {"type": "string", "pattern": "^[a-f0-9]{64}$"},
        "timeout": {"type": "integer", "minimum": 1, "maximum": 3600},
        "retries": {"type": "integer", "minimum": 0, "maximum": 10},
    },
    "additionalProperties": False,
    "required": ["enabled", "scheme", "host", "port", "path", "timeout", "retries"],
}

PATCH_REVERSE = {
    "type": "object",
    "properties": {
        "enabled": {"type": "boolean"},
        "scheme": {"enum": ["http", "https"]},
        "host": {"type": "string", "maxLength": 256},
        "port": {"type": "integer", "minimum": 1, "maximum": 65535},
        "path": {"type": "string", "maxLength": 256},
        "password": {"type": "string", "maxLength": 32},
        "password_hash": {"type": "string", "pattern": "^[a-f0-9]{64}$"},
        "device_id": {"type": "string", "pattern": "^[_a-zA-Z][a-zA-Z0-9_.-]{0,63}$"},
        "timeout": {"type": "integer", "minimum": 1, "maximum": 3600},
    },
    "additionalProperties": False,
    "required": ["enabled", "scheme", "host", "port", "path", "device_id", "timeout"],
}

POST_INTROSPECT = {
    "type": "object",
    "properties": {"imports": {"type": "array", "items": {"type": "string"}}, "code": {"type": "string"}},
    "additionalProperties": False,
    "required": ["code"],
}


_EVENT_HANDLER_PROPERTIES = {
    # `drivers` would hide behind the call that lists the drivers
    "id": {"type": "string", "pattern": ID_PATTERN, "not": {"enum": ["drivers"]}},
    "driver": {"type": "string"},
    "driver_display_name": {},  # clients may send it back
    "error": {"type": ["string", "null"]},
    "display_name": {"type": "string", "maxLength": 64},
    "enabled": {"type": "boolean"},
    "profile": {"type": ["string", "null"]},
    "params": {"type": "object"},
}

POST_EVENT_HANDLERS = {
    "type": "object",
    "properties": _EVENT_HANDLER_PROPERTIES | {"copy_of": {"type": "string"}},
    "additionalProperties": False,
    "required": ["driver"],
}

PATCH_EVENT_HANDLER = {
    "type": "object",
    "properties": _EVENT_HANDLER_PROPERTIES,
    "additionalProperties": False,
}

PUT_EVENT_HANDLERS = {
    "type": "array",
    "items": {
        "type": "object",
        "properties": _EVENT_HANDLER_PROPERTIES,
        "additionalProperties": True,  # a newer version may have made the backup
        "required": ["driver"],
    },
}


_PROFILE_PROPERTIES = {
    "id": {"type": "string", "pattern": ID_PATTERN},
    "driver": {"type": "string"},
    "driver_display_name": {},  # clients may send it back
    "error": {"type": ["string", "null"]},
    "display_name": {"type": "string", "maxLength": 64},
    "params": {"type": "object"},
}

POST_PROFILES = {
    "type": "object",
    "properties": _PROFILE_PROPERTIES | {"copy_of": {"type": "string"}},
    "additionalProperties": False,
    "required": ["driver"],
}

PATCH_PROFILE = {
    "type": "object",
    "properties": _PROFILE_PROPERTIES,
    "additionalProperties": False,
}

PUT_PROFILES = {
    "type": "array",
    "items": {
        "type": "object",
        "properties": _PROFILE_PROPERTIES,
        "additionalProperties": True,  # a newer version may have made the backup
        "required": ["driver"],
    },
}


def validate(
    params: Any,
    schema: GenericJSONDict,
    invalid_field_code: str | Callable = "invalid-field",
    unexpected_field_code: str | Callable = "invalid-request",
    missing_field_code: str | Callable = "missing-field",
    invalid_request_code: str = "invalid-request",
    invalid_field_name: str = "field",
    unexpected_field_name: str = "field",
    missing_field_name: str = "field",
) -> None:
    validation_error = json_utils.find_schema_error(params, schema)
    if validation_error:
        error, field = validation_error
        if error == "invalid":
            if field:
                if callable(invalid_field_code):
                    invalid_field_code = invalid_field_code(field)

                raise APIError(400, invalid_field_code, **{invalid_field_name: field})
            else:
                raise APIError(400, invalid_request_code)
        elif error == "missing":
            if callable(missing_field_code):
                missing_field_code = missing_field_code(field)

            raise APIError(400, missing_field_code, **{missing_field_name: field})
        elif error == "unexpected":
            if callable(unexpected_field_code):
                unexpected_field_code = unexpected_field_code(field)

            raise APIError(400, unexpected_field_code, **{unexpected_field_name: field})
        else:
            raise APIError(400, "invalid-request")
