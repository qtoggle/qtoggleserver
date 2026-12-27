from qtoggleserver.utils.drivers import ID_PATTERN


_DRIVER_PROFILE_PROPERTIES = {
    "id": {"type": "string", "pattern": ID_PATTERN},
    "driver": {"type": "string"},
    "driver_display_name": {},  # clients may send it back
    "error": {"type": ["string", "null"]},
    "display_name": {"type": "string", "maxLength": 64},
    "params": {"type": "object"},
}

POST_DRIVER_PROFILES = {
    "type": "object",
    "properties": _DRIVER_PROFILE_PROPERTIES | {"copy_of": {"type": "string"}, "copy_of_instance": {"type": "string"}},
    "additionalProperties": False,
    "required": ["driver"],
}

PATCH_DRIVER_PROFILE = {
    "type": "object",
    "properties": _DRIVER_PROFILE_PROPERTIES,
    "additionalProperties": False,
}

POST_MATCHING_INSTANCES = {"type": "array", "items": {"type": "string"}}

PUT_DRIVER_PROFILES = {
    "type": "array",
    "items": {
        "type": "object",
        "properties": _DRIVER_PROFILE_PROPERTIES,
        "additionalProperties": True,  # a newer version may have made the backup
        "required": ["driver"],
    },
}
