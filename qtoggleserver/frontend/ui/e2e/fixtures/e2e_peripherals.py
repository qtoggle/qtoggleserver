"""A peripheral for the end-to-end tests: it needs no hardware, and has the boolean ports named in `port_ids`."""

from typing import Any

from qtoggleserver.core import ports as core_ports
from qtoggleserver.core.typing import NullablePortValue
from qtoggleserver.peripherals import Peripheral, PeripheralPort


class E2EPort(PeripheralPort):
    TYPE = core_ports.TYPE_BOOLEAN

    async def read_value(self) -> NullablePortValue:
        return False


class E2EPeripheral(Peripheral):
    def __init__(self, *, dummy: str = "", port_ids: list[str] | None = None, **kwargs: Any) -> None:
        super().__init__(**kwargs)
        self.dummy = dummy
        self.port_ids = port_ids or []

    async def make_port_args(self) -> list:
        return [{"driver": E2EPort, "id": port_id} for port_id in self.port_ids]

    async def handle_enable(self) -> None:
        self.set_online(True)
