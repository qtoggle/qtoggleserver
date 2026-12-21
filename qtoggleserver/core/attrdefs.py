"""Attribute definition helpers shared by ports and the device. Fields starting with `_` are for the server only."""

import copy
import inspect

from qtoggleserver.core.typing import AttributeDefinition, AttributeDefinitions, GenericJSONDict


# Fields that may hold a callable, called when definitions are resolved
CALLABLE_FIELDS = ("_enabled", "modifiable", "min", "max")

# Boolean fields that clients take as false when missing
_FALSE_BY_DEFAULT_FIELDS = ("integer", "reconnect")


async def resolve(attrdefs: AttributeDefinitions, *args) -> AttributeDefinitions:
    """Call the callable fields of each definition with `args`, and leave out the disabled definitions."""

    resolved = {}
    for name, attrdef in attrdefs.items():
        attrdef = dict(attrdef)
        for field in CALLABLE_FIELDS:
            value = attrdef.get(field)
            if callable(value):
                value = value(*args)
                if inspect.isawaitable(value):
                    value = await value
                attrdef[field] = value

        if attrdef.pop("_enabled", True):
            resolved[name] = attrdef

    return resolved


def to_schema(attrdef: AttributeDefinition) -> GenericJSONDict:
    """Return the JSON Schema that values of `attrdef` must match."""

    type_ = attrdef["type"]
    schema = {"type": type_}

    if type_ == "string":
        if "min" in attrdef:
            schema["minLength"] = attrdef["min"]
        if "max" in attrdef:
            schema["maxLength"] = attrdef["max"]
    elif type_ == "number":
        if attrdef.get("integer"):
            schema["type"] = "integer"
        if "min" in attrdef:
            schema["minimum"] = attrdef["min"]
        if "max" in attrdef:
            schema["maximum"] = attrdef["max"]

    if "pattern" in attrdef:
        schema["pattern"] = attrdef["pattern"]

    if "choices" in attrdef:
        schema["enum"] = [c["value"] for c in attrdef["choices"]]

    return schema


def to_json(attrdef: AttributeDefinition) -> AttributeDefinition:
    """Return `attrdef` as clients see it, without server-only fields and false boolean fields."""

    return copy.deepcopy(
        {k: v for k, v in attrdef.items() if not k.startswith("_") and (v or k not in _FALSE_BY_DEFAULT_FIELDS)}
    )
