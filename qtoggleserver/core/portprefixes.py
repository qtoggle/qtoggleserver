"""Keeps track of who may use the part of a port id that comes before a dot."""

from qtoggleserver.core import ports as core_ports


# An owner, such as a slave, has the prefix for itself. A `None` owner only keeps such owners away from it.
_owners_by_prefix: dict[str, object | None] = {}


class PrefixInUse(Exception):
    def __init__(self, prefix: str, owner: object | None) -> None:
        self.prefix: str = prefix

        super().__init__(f"Port ids that start with {prefix}. are used by {owner or 'this device'}")


def _overlap(prefix1: str, prefix2: str) -> bool:
    return f"{prefix1}.".startswith(f"{prefix2}.") or f"{prefix2}.".startswith(f"{prefix1}.")


def check(prefix: str, owner: object | None = None) -> None:
    """Raise `PrefixInUse` if `owner` can't reserve `prefix`, because of another reservation or of a local port."""

    for other_prefix, other_owner in _owners_by_prefix.items():
        if other_owner is not owner and _overlap(prefix, other_prefix):
            raise PrefixInUse(prefix, other_owner)

    if owner:
        for port in core_ports.get_all():
            if port.get_prefix_owner() is None and port.get_id().startswith(f"{prefix}."):
                raise PrefixInUse(prefix, None)


def reserve(prefix: str, owner: object | None = None) -> None:
    check(prefix, owner)
    _owners_by_prefix[prefix] = owner


def release(prefix: str, owner: object | None = None) -> None:
    """Give up a reservation. One that somebody else has is left alone."""

    if _owners_by_prefix.get(prefix) is owner:
        _owners_by_prefix.pop(prefix, None)


def get_owner(port_id: str) -> object | None:
    """Return the only one who may have a port with this id, or `None` if any local port may use it."""

    parts = port_id.split(".")
    prefixes = (".".join(parts[:i]) for i in range(1, len(parts)))

    return next((owner for p in prefixes if (owner := _owners_by_prefix.get(p))), None)
