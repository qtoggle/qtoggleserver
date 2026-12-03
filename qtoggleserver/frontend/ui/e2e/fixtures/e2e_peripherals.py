"""A peripheral for the end-to-end tests: it needs no hardware and has no ports."""

from typing import Any

from qtoggleserver.peripherals import Peripheral


class E2EPeripheral(Peripheral):
    def __init__(self, *, dummy: str = "", **kwargs: Any) -> None:
        super().__init__(**kwargs)
        self.dummy = dummy

    async def make_port_args(self) -> list:
        return []

    async def handle_enable(self) -> None:
        self.set_online(True)
