import hashlib
import re

from qtoggleserver.core import attrdefs as core_attrdefs
from qtoggleserver.core.device import attrs as core_device_attrs
from qtoggleserver.core.typing import Attributes


def generate_password(master_key: str, mac_address: str, username: str) -> str:
    mac_stripped = re.sub("[^A-F0-9]", "", mac_address.upper())
    to_hash = f"{master_key}:{mac_stripped}:{username}"

    return hashlib.sha256(to_hash.encode()).hexdigest()[:32]  # max 32 chars allowed in password


def hide_sensitive(attrs: Attributes) -> Attributes:
    """Return a copy of a slave's device attributes with the sensitive ones hidden, since older slaves show their Wi-Fi
    key."""

    # COMPAT: slaves on qToggle API 1.4 hide these themselves; so this, along with `drop_hidden_by_master()`, is only
    # for older implementations

    # A definition that overrides a standard one keeps the standard values of the fields that it leaves out
    std_attrdefs = core_device_attrs.ATTRDEFS
    own_attrdefs = {n: std_attrdefs.get(n, {}) | attrdef for n, attrdef in attrs.get("definitions", {}).items()}

    return core_attrdefs.hide_sensitive(std_attrdefs | own_attrdefs, attrs)
