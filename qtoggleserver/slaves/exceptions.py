from typing import TYPE_CHECKING

from qtoggleserver.core import api as core_api
from qtoggleserver.core import responses as core_responses


if TYPE_CHECKING:
    from .devices import Slave


class SlaveError(Exception):
    pass


class InvalidDevice(SlaveError):
    pass


class NoListenSupport(SlaveError):
    def __init__(self, name: str) -> None:
        self.name: str = name

        super().__init__(f"Device {name} has no listen support")


class DeviceAlreadyExists(SlaveError):
    def __init__(self, name: str) -> None:
        self.name: str = name

        super().__init__(f"Device {name} already exists")


class DeviceNameReserved(DeviceAlreadyExists):
    """The name can't be a port id prefix, since `prefix` is already reserved."""

    def __init__(self, name: str, prefix: str) -> None:
        super().__init__(name)
        self.args = (f"Device name {name} can't be used: port ids that start with {prefix}. are reserved",)
        self.prefix: str = prefix


class DeviceRenamed(SlaveError):
    def __init__(self, slave: Slave) -> None:
        self.slave: Slave = slave

        super().__init__(f"{slave} renamed")


class DeviceOffline(SlaveError):
    def __init__(self, slave: Slave) -> None:
        self.slave: Slave = slave

        super().__init__(f"{slave} is offline")


class PortNotFound(SlaveError):
    def __init__(self, slave: Slave, id_: str) -> None:
        self.slave: Slave = slave
        self.id: str = id_

        super().__init__(f"Could not find port {id_} of {slave}")


def adapt_api_error(error: Exception) -> Exception:
    if isinstance(
        error, (core_responses.HostUnreachable, core_responses.NetworkUnreachable, core_responses.UnresolvableHostname)
    ):
        return core_api.APIError(500, "unreachable")
    elif isinstance(error, core_responses.ConnectionRefused):
        return core_api.APIError(500, "connection-refused")
    elif isinstance(error, core_responses.InvalidJson):
        return core_api.APIError(500, "invalid-device")
    elif isinstance(error, core_responses.Timeout):
        return core_api.APIError(500, "device-timeout")
    elif isinstance(error, core_responses.HTTPError):
        return core_api.APIError.from_http_error(error)
    elif isinstance(error, DeviceOffline):
        return core_api.APIError(500, "device-offline")
    elif isinstance(error, InvalidDevice):
        return core_api.APIError(500, "invalid-device")
    elif isinstance(error, core_responses.AuthError):
        return core_api.APIError(400, "forbidden")  # yes, 400, since it's a slave authorization issue
    elif isinstance(error, DeviceNameReserved):
        return core_api.APIError(400, "reserved-prefix", prefix=error.prefix)
    elif isinstance(error, DeviceAlreadyExists):
        return core_api.APIError(400, "duplicate-device")
    elif isinstance(error, core_api.APIError):
        return error
    else:  # leave error unchanged since it's probably an internal exception
        return error
