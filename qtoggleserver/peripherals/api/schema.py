from qtoggleserver.peripherals.peripheral import NAME_PATTERN


NAME_SCHEMA = {"oneOf": [{"type": "string", "pattern": NAME_PATTERN}, {"type": "null"}]}

POST_PERIPHERALS = {
    "type": "object",
    "properties": {
        "driver": {
            "type": "string",
        },
        "name": NAME_SCHEMA,
        "display_name": {"type": "string", "maxLength": 64},
        "force_enabled": {"oneOf": [{"type": "boolean"}, {"type": "null"}]},
        "profile_id": {"type": ["string", "null"]},
        "params": {"type": "object"},
        "copy_of": {"type": "string"},
    },
    "additionalProperties": True,
    "required": [
        "driver",
    ],
}

PATCH_PERIPHERAL = {
    "type": "object",
    "properties": {
        "driver": {
            "type": "string",
        },
        "name": NAME_SCHEMA,
        "display_name": {"type": "string", "maxLength": 64},
        "force_enabled": {"oneOf": [{"type": "boolean"}, {"type": "null"}]},
        "profile_id": {"type": ["string", "null"]},
        "params": {"type": "object"},
    },
    "additionalProperties": True,
    "required": [
        "driver",
    ],
}

PUT_PERIPHERALS = {
    "type": "array",
    "items": {
        "type": "object",
        "properties": {
            "id": {"type": "string", "pattern": NAME_PATTERN},
            "driver": {
                "type": "string",
            },
            "name": NAME_SCHEMA,
            "display_name": {"type": "string", "maxLength": 64},
            "profile_id": {"type": ["string", "null"]},
            "params": {"type": "object"},
            "force_enabled": {"oneOf": [{"type": "boolean"}, {"type": "null"}]},
        },
        "additionalProperties": True,
        "required": [
            "driver",
        ],
    },
}
