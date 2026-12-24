"""Attribute definition helpers shared by ports and the device. Fields starting with `_` are for the server only."""

import copy
import inspect

from typing import Any

from qtoggleserver.core.typing import AttributeDefinition, AttributeDefinitions, Attributes, GenericJSONDict


# Fields that may hold a callable, called when definitions are resolved
CALLABLE_FIELDS = ("_enabled", "_standard", "modifiable", "min", "max")

# Boolean fields that clients take as false when missing
_FALSE_BY_DEFAULT_FIELDS = ("integer", "reconnect")

# JSON Schema keywords for `min` and `max`, by attrdef type
_LIMIT_KEYWORDS = {
    "string": ("minLength", "maxLength"),
    "number": ("minimum", "maximum"),
    "list": ("minItems", "maxItems"),
    "object": ("minProperties", "maxProperties"),
}

# The spec doesn't allow these as names of devices or ids of ports, except for `__proto__`, which JavaScript clients
# can't use as a key
RESERVED_NAMES = [
    "add",
    "definitions",
    "delete",
    "remove",
    "reverse",
    "scan",
    "value",
    "pending_value",
    "webhooks",
    "provisioning",
    "last_value",
    "last_read_value",
    "last_written_value",
    "__proto__",
]

# What reading a sensitive string gives when it is not empty
HIDDEN_VALUE = "set"

_MISSING = object()

# The Python types of values, by attrdef type; values of the other types may be anything
_VALUE_TYPES = {"boolean": bool, "number": (int, float), "string": str, "list": list, "object": dict}

# The spec's rule for the keys of maps (objects with free keys)
_MAP_KEY_SCHEMA = {"minLength": 1, "maxLength": 256}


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
    """Return the JSON Schema that values of `attrdef` must match. Without a `type`, any value does."""

    type_ = attrdef.get("type")
    if type_ is None:
        return {}
    if type_ == "union":
        variants = [to_schema(v) for v in attrdef["variants"]]
        if attrdef.get("nullable"):
            variants.append({"type": "null"})
        return {"anyOf": variants} | attrdef.get("_schema", {})

    schema = {"type": "array" if type_ == "list" else type_}

    if type_ == "number" and attrdef.get("integer"):
        schema["type"] = "integer"
    elif type_ == "list":
        schema["items"] = to_schema(attrdef["items"])
        if attrdef.get("unique"):
            schema["uniqueItems"] = True
    elif type_ == "object":
        if "properties" in attrdef:
            properties = attrdef["properties"]
            schema["properties"] = {name: to_schema(d) for name, d in properties.items()}
            required = [name for name, d in properties.items() if d.get("required")]
            if required:
                schema["required"] = required
            schema["additionalProperties"] = False
        else:
            schema["additionalProperties"] = to_schema(attrdef["values"])
            schema["propertyNames"] = _MAP_KEY_SCHEMA
            if "keys" in attrdef:
                schema["propertyNames"] = {"allOf": [_MAP_KEY_SCHEMA, to_schema(attrdef["keys"])]}

    if type_ in _LIMIT_KEYWORDS:
        for field, keyword in zip(("min", "max"), _LIMIT_KEYWORDS[type_], strict=True):
            if field in attrdef:
                schema[keyword] = attrdef[field]

    if "pattern" in attrdef:
        schema["pattern"] = attrdef["pattern"]

    if "choices" in attrdef:
        schema["enum"] = [c["value"] for c in attrdef["choices"]]

    if "exclude" in attrdef:
        schema["not"] = {"enum": attrdef["exclude"]}

    # The other keywords ignore null, except for `enum`
    if attrdef.get("nullable"):
        schema["type"] = [schema["type"], "null"]
        if "enum" in schema:
            schema["enum"].append(None)

    # Rules that clients aren't told about
    return schema | attrdef.get("_schema", {})


def to_json(attrdef: AttributeDefinition) -> AttributeDefinition:
    """Return `attrdef` as clients see it, at any depth, without server-only fields and false boolean fields."""

    result = copy.deepcopy(
        {k: v for k, v in attrdef.items() if not k.startswith("_") and (v or k not in _FALSE_BY_DEFAULT_FIELDS)}
    )
    for field in ("items", "keys", "values"):
        if field in result:
            result[field] = to_json(result[field])
    if "properties" in result:
        result["properties"] = {name: to_json(d) for name, d in result["properties"].items()}
    if "variants" in result:
        result["variants"] = [to_json(d) for d in result["variants"]]

    return result


def _hide(attrdef: AttributeDefinition, value: Any) -> Any:
    if attrdef.get("sensitive"):
        if isinstance(value, str):
            return HIDDEN_VALUE if value else ""
        return None

    for variant in attrdef.get("variants", []):
        if isinstance(value, _VALUE_TYPES.get(variant.get("type"), object)):
            value = _hide(variant, value)

    if isinstance(value, list) and "items" in attrdef:
        return [_hide(attrdef["items"], v) for v in value]
    if isinstance(value, dict) and "properties" in attrdef:
        return hide_sensitive(attrdef["properties"], value)
    if isinstance(value, dict) and "values" in attrdef:
        return {k: _hide(attrdef["values"], v) for k, v in value.items()}

    return value


def hide_sensitive(attrdefs: AttributeDefinitions, attrs: Attributes) -> Attributes:
    """Return a copy of `attrs` as anyone may see them, telling only whether sensitive values are set."""

    return {n: _hide(attrdefs[n], v) if n in attrdefs else v for n, v in attrs.items()}


def _restore_hidden(attrdef: AttributeDefinition, value: Any, stored: Any) -> Any:
    if attrdef.get("sensitive"):
        if stored is not _MISSING and value == _hide(attrdef, stored):
            return stored
        return _MISSING if value == HIDDEN_VALUE else value

    for variant in attrdef.get("variants", []):
        type_ = _VALUE_TYPES.get(variant.get("type"), object)
        if isinstance(value, type_):
            value = _restore_hidden(variant, value, stored if isinstance(stored, type_) else _MISSING)

    if isinstance(value, dict) and "properties" in attrdef:
        return restore_hidden(attrdef["properties"], value, stored if isinstance(stored, dict) else {})

    return value


def restore_hidden(attrdefs: AttributeDefinitions, attrs: Attributes, stored: Attributes) -> Attributes:
    """Return a copy of `attrs` whose hidden values are replaced with the ones in `stored`, or left out if they aren't
    there. It doesn't look inside lists and maps, where an entry can't be told from a renamed or removed one."""

    restored = {n: _restore_hidden(attrdefs.get(n, {}), v, stored.get(n, _MISSING)) for n, v in attrs.items()}
    return {n: v for n, v in restored.items() if v is not _MISSING}


def fill_defaults(attrdef: AttributeDefinition, value: Any) -> Any:
    """Return `value` with the defaults of its missing keys, at any depth."""

    for variant in attrdef.get("variants", []):
        if isinstance(value, _VALUE_TYPES.get(variant.get("type"), object)):
            return fill_defaults(variant, value)

    if isinstance(value, list) and "items" in attrdef:
        return [fill_defaults(attrdef["items"], v) for v in value]
    if isinstance(value, dict) and "properties" in attrdef:
        properties = attrdef["properties"]
        value = {k: d["default"] for k, d in properties.items() if "default" in d} | value
        return {k: fill_defaults(properties.get(k, {}), v) for k, v in value.items()}
    if isinstance(value, dict) and "values" in attrdef:
        return {k: fill_defaults(attrdef["values"], v) for k, v in value.items()}

    return value


def _holds_hidden(attrdef: AttributeDefinition, value: Any) -> bool:
    if attrdef.get("sensitive"):
        return value in (HIDDEN_VALUE, None)

    inner = []
    if isinstance(value, list) and "items" in attrdef:
        inner = [(attrdef["items"], v) for v in value]
    elif isinstance(value, dict) and "properties" in attrdef:
        inner = [(d, value[k]) for k, d in attrdef["properties"].items() if k in value]
    elif isinstance(value, dict) and "values" in attrdef:
        inner = [(attrdef["values"], v) for v in value.values()]
    elif "variants" in attrdef:
        inner = [(d, value) for d in attrdef["variants"] if isinstance(value, _VALUE_TYPES.get(d.get("type"), object))]

    return any(_holds_hidden(d, v) for d, v in inner)


def drop_hidden(attrdefs: AttributeDefinitions, attrs: Attributes) -> Attributes:
    """Return a copy of `attrs` without those that hold a hidden value, at any depth. Backups have such values, and
    restoring them would set them."""

    return {n: v for n, v in attrs.items() if not _holds_hidden(attrdefs.get(n, {}), v)}
