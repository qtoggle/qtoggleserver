"""Converts the event filters that older versions had in the config file."""

# COMPAT: this whole module is for config files of servers < 0.42

import logging

from typing import Any


logger = logging.getLogger(__name__)

_ANY_VALUE = "any"
_TRANSITION_SUFFIX = "_transition"


def _convert_transition(transition: list[Any]) -> dict[str, Any]:
    return {side: v for side, v in zip(("from", "to"), transition, strict=True) if v != _ANY_VALUE}


def convert_filter(old_filter: dict[str, Any]) -> dict[str, Any]:
    """Return the same filter with fixed keys, instead of ones made from attribute names, such as `port_<attr>`."""

    new_filter = {}
    for key, value in old_filter.items():
        part_name, _, name = key.partition("_")

        if (key == "type" and value) or (key == "expression" and isinstance(value, str)):
            new_filter[key] = value
        elif part_name not in ("port", "device", "slave") or not name:
            logger.warning('dropping filter key "%s", which had no effect', key)
        else:
            part = new_filter.setdefault(part_name, {})
            if key == "port_value" and isinstance(value, str):
                part["value_expression"] = value
            elif key == "port_value_transition":
                part["value_transition"] = _convert_transition(value)
            elif key in ("port_id", "port_value", "slave_name"):
                part[name] = value
            elif name.endswith(_TRANSITION_SUFFIX):
                attr_name = name.removesuffix(_TRANSITION_SUFFIX)
                part.setdefault("attr_transitions", {})[attr_name] = _convert_transition(value)
            else:
                part.setdefault("attrs", {})[name] = value

    return new_filter
