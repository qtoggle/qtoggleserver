from typing import Any

import jsonschema


# Unlike draft 4, draft 2020-12 counts 1.0 as an integer; keep integers strict so the API doesn't change
_Validator = jsonschema.validators.extend(
    jsonschema.Draft202012Validator,
    type_checker=jsonschema.Draft202012Validator.TYPE_CHECKER.redefine(
        "integer", lambda checker, instance: isinstance(instance, int) and not isinstance(instance, bool)
    ),
)


def find_error(value: Any, schema: dict[str, Any]) -> tuple[str, str | None] | None:
    """Return why `value` doesn't match `schema` (`invalid`, `missing` or `unexpected`), and the top-level field."""

    try:
        _Validator(schema=schema).validate(value)
    except jsonschema.ValidationError as e:
        if e.path:
            # Report the top-level field (such as the attribute), not a key or index inside its value
            return "invalid", next((p for p in e.path if isinstance(p, str)), None)
        if e.validator == "required":
            return "missing", next(name for name in e.validator_value if name not in e.instance)
        if e.validator == "additionalProperties":
            return "unexpected", next(name for name in e.instance if name not in e.schema.get("properties", {}))
        return "invalid", None

    return None
