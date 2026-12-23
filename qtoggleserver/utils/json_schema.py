import re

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
        return None
    except jsonschema.ValidationError as e:
        if e.path:
            # Report the top-level field (such as the attribute), not a key or index inside its value
            field = next((p for p in e.path if isinstance(p, str)), None)
            return "invalid", field
        else:
            try:
                field = re.match(r"\'(\w+)\' is a required property", e.message).group(1)
                return "missing", field
            except Exception:
                try:
                    field = re.match(r"Additional properties are not allowed \(u?\'(\w+)\'.*", e.message).group(1)
                    return "unexpected", field
                except Exception:
                    return "invalid", None
