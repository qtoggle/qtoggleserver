"""Keeps the dashboard, the port groups and the prefs of users working when ports are renamed."""

import logging

from typing import Any

from qtoggleserver import persist
from qtoggleserver.core import events as core_events
from qtoggleserver.core import ports as core_ports
from qtoggleserver.core import references as core_references
from qtoggleserver.core.references import Renames

from .events import DashboardUpdateEvent, FrontendSettingsUpdateEvent


# Where the prefs keep the options of a port, after its id
_PORT_PREFS_KEY = "history_chart"

logger = logging.getLogger(__name__)


def _replace_in_panels(node: Any, new_ids: dict[str, str]) -> Any:
    """Return a copy of the panels, with the port ids of their widgets replaced."""

    if isinstance(node, list):
        return [_replace_in_panels(n, new_ids) for n in node]
    if not isinstance(node, dict):
        return node

    node = {k: _replace_in_panels(v, new_ids) for k, v in node.items()}
    if isinstance(port_id := node.get("portId"), str):
        node["portId"] = new_ids.get(port_id, port_id)
    if isinstance(port_ids := node.get("portIds"), list):
        node["portIds"] = [new_ids.get(i, i) if isinstance(i, str) else i for i in port_ids]

    return node


async def _replace_in_dashboard(renames: Renames) -> None:
    panels = await persist.get_value("dashboard_panels", default=[])
    new_panels = _replace_in_panels(panels, renames.port_ids)
    if new_panels == panels:
        return

    logger.debug("replacing the ids of renamed ports in dashboard")
    await persist.set_value("dashboard_panels", new_panels)
    await core_events.trigger(DashboardUpdateEvent(panels=new_panels))


def _get_new_prefixes(new_ids: dict[str, str]) -> dict[str, str]:
    """Tell how the port groups change: `a.b.x` renamed to `c.b.x` moves `a.b` to `c.b`, and `a` to `c`."""

    prefixes = {}
    for old_id, new_id in new_ids.items():
        old_parts, new_parts = old_id.split("."), new_id.split(".")
        while len(old_parts) > 1 and len(new_parts) > 1 and old_parts.pop() == new_parts.pop():
            prefixes.setdefault(".".join(old_parts), ".".join(new_parts))

    return {o: n for o, n in prefixes.items() if o != n}


async def _replace_in_groups(renames: Renames) -> None:
    settings = await persist.get_value("frontend_settings", default={})
    groups = settings.get("port_groups") or {}
    moved = {o: n for o, n in _get_new_prefixes(renames.port_ids).items() if o in groups}
    if not moved:
        return

    # Other ports may still be in the old group, such as virtual ones
    port_ids = [p.get_id() for p in core_ports.get_all()]
    in_use = {p for p in {*moved, *moved.values()} if any(i.startswith(f"{p}.") for i in port_ids)}
    new_groups = {k: v for k, v in groups.items() if k not in moved or k in in_use}
    for old_prefix, new_prefix in moved.items():
        # A group that has other ports already doesn't take the name of those that join it
        if new_prefix not in in_use:
            new_groups.setdefault(new_prefix, groups[old_prefix])

    logger.debug("moving the settings of port groups: %s", ", ".join(f"{o} to {n}" for o, n in moved.items()))
    settings = settings | {"port_groups": new_groups}
    await persist.set_value("frontend_settings", settings)
    await core_events.trigger(FrontendSettingsUpdateEvent(settings=settings))


def _pop_port_prefs(node: dict[str, Any], path: list[str]) -> Any:
    """Take out what is at `path`, along with the parents that become empty."""

    child = node.get(path[0])
    if len(path) == 1:
        return node.pop(path[0], None)
    if not isinstance(child, dict):
        return None

    value = _pop_port_prefs(child, path[1:])
    if not child:
        del node[path[0]]

    return value


async def _replace_in_prefs(renames: Renames) -> None:
    for prefs in await persist.query("frontend_prefs"):
        if not isinstance(ports := prefs.get("ports"), dict):
            continue

        # Take out all of them first, since the new id of a port may be the old one of another
        options = {n: _pop_port_prefs(ports, [*o.split("."), _PORT_PREFS_KEY]) for o, n in renames.port_ids.items()}
        options = {i: v for i, v in options.items() if v is not None}
        if not options:
            continue

        for port_id, value in options.items():
            node = ports
            for part in port_id.split("."):
                node = node.setdefault(part, {})
            node[_PORT_PREFS_KEY] = value

        logger.debug('moving the options of renamed ports in the prefs of "%s"', prefs["id"])
        await persist.replace("frontend_prefs", prefs["id"], prefs)


def init() -> None:
    for handler in (_replace_in_dashboard, _replace_in_groups, _replace_in_prefs):
        core_references.add_handler(handler)
