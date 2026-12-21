"""Print the server's standard attribute definitions as JSON, for the UI test that keeps its copies in sync.

Write the output to `src/attrdefs/server-std.json` in the UI folder.
"""

import json

from qtoggleserver.core import attrdefs as core_attrdefs
from qtoggleserver.core import ports as core_ports
from qtoggleserver.core.device import attrs as device_attrs


# The time zones come from the machine the server runs on
SKIPPED_FIELDS = {("device", "timezone", "choices")}


def spec_fields(kind: str, name: str, attrdef: dict) -> dict:
    # Callable fields are only known at runtime
    return {
        field: value
        for field, value in core_attrdefs.to_json(attrdef).items()
        if not callable(value) and (kind, name, field) not in SKIPPED_FIELDS
    }


def get_attrdefs() -> dict:
    return {
        "device": {
            name: spec_fields("device", name, attrdef)
            for name, attrdef in device_attrs.ATTRDEFS.items()
            if attrdef.get("_standard")
        },
        "port": {name: spec_fields("port", name, attrdef) for name, attrdef in core_ports.STANDARD_ATTRDEFS.items()},
    }


def main() -> None:
    print(json.dumps(get_attrdefs(), indent=4, sort_keys=True))


if __name__ == "__main__":
    main()
