"""Registry of reserved port id prefixes. A prefix is the part of a port id before one of its dots: `a.b.c` has the
prefixes `a` and `a.b`.

A reservation is either exclusive or shared. An exclusive one has an owner, such as a slave, and only the ports of that
owner may use the prefix. A shared one has no owner: any local port may use the prefix, but nobody can reserve it
exclusively. Whoever reserves a prefix must release it."""

from qtoggleserver.core import ports as core_ports


# The owner is `None` for shared reservations
_owners_by_prefix: dict[str, object | None] = {}


class PrefixInUse(Exception):
    def __init__(self, prefix: str, owner: object | None) -> None:
        self.prefix: str = prefix

        super().__init__(f"Port ids that start with {prefix}. are used by {owner or 'this device'}")


def _overlap(prefix1: str, prefix2: str) -> bool:
    """Tell if the prefixes are the same, or if one contains the other, as `a` contains `a.b`."""

    return f"{prefix1}.".startswith(f"{prefix2}.") or f"{prefix2}.".startswith(f"{prefix1}.")


def check(prefix: str, owner: object | None = None) -> None:
    """Raise `PrefixInUse` if `reserve()` would fail with the same arguments. This reserves nothing."""

    for other_prefix, other_owner in _owners_by_prefix.items():
        if other_owner is not owner and _overlap(prefix, other_prefix):
            raise PrefixInUse(prefix, other_owner)

    if owner:
        for port in core_ports.get_all():
            if port.get_prefix_owner() is None and port.get_id().startswith(f"{prefix}."):
                raise PrefixInUse(prefix, None)


def reserve(prefix: str, owner: object | None = None) -> None:
    """Reserve a prefix, exclusively if there is an `owner`. Raise `PrefixInUse` if it overlaps a prefix of another
    owner or, for an exclusive reservation, a shared prefix or the id of a local port."""

    check(prefix, owner)
    _owners_by_prefix[prefix] = owner


def release(prefix: str, owner: object | None = None) -> None:
    """Remove the reservation made with the same arguments. Do nothing if there is none, or if it has another owner."""

    if _owners_by_prefix.get(prefix) is owner:
        _owners_by_prefix.pop(prefix, None)


def get_owner(port_id: str) -> object | None:
    """Return the owner whose exclusive prefix the port id has, or `None` if it has no such prefix."""

    parts = port_id.split(".")
    prefixes = (".".join(parts[:i]) for i in range(1, len(parts)))

    return next((owner for p in prefixes if (owner := _owners_by_prefix.get(p))), None)
