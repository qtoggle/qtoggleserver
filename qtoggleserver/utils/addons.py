"""Tells which installed add-ons are too old for this server. When run as a module, as `docker-entrypoint.sh` does, it
prints what to install to upgrade them."""

import re

from importlib import metadata


# The oldest version of each add-on that works with this server, by the module that holds its drivers. Add an entry only
# when a change in the server breaks the older versions.
MIN_VERSIONS = {
    "qtoggleserver.zigbee2mqtt": ("qtoggleserver-zigbee2mqtt", "1.12.0"),
}

# What add-ons have when they run from their source code
_DEV_VERSION = "0.0.0"


def _parse_version(version: str) -> tuple[int, ...]:
    """Return the numbers of a version, without any prerelease part or trailing zeros."""

    numbers = re.match(r"\d+(\.\d+)*", version).group()

    return tuple(int(n) for n in re.sub(r"(\.0+)+$", "", numbers).split("."))


def get_outdated_version(package: str, min_version: str) -> str | None:
    """Return the installed version of a package if it is older than `min_version`."""

    try:
        version = metadata.version(package)
    except metadata.PackageNotFoundError:
        return None

    if version == _DEV_VERSION or _parse_version(version) >= _parse_version(min_version):
        return None

    return version


def get_requirements() -> list[str]:
    """Return what to install to upgrade the add-ons that are too old."""

    return [
        f"{package}=={min_version}"
        for package, min_version in MIN_VERSIONS.values()
        if get_outdated_version(package, min_version)
    ]


if __name__ == "__main__":
    for requirement in get_requirements():
        print(requirement)
