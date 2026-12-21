"""A peripheral for the end-to-end tests: it needs no hardware, and has the boolean ports named in `port_ids` and
`input_ids`."""

from typing import Any

from qtoggleserver.core import ports as core_ports
from qtoggleserver.core.typing import NullablePortValue
from qtoggleserver.peripherals import Peripheral, PeripheralPort


class E2EPort(PeripheralPort):
    TYPE = core_ports.TYPE_BOOLEAN

    async def read_value(self) -> NullablePortValue:
        return False


class E2EInputPort(E2EPort):
    """A port with a group of its own, placed between the General and Details groups, and an attribute with a list."""

    ADDITIONAL_ATTRDEFS = {
        "pull_up": {
            "display_name": "Pull Up",
            "type": "boolean",
            "modifiable": True,
            "group": "input pins",
            "order": 150,
        },
        "gestures": {
            "display_name": "Gestures",
            "type": "list",
            "items": {"type": "object", "properties": {"presses": {"type": "number", "required": True}}},
            "modifiable": True,
            "group": "input pins",
            "order": 160,
        },
    }

    _pull_up = False
    _gestures = [{"presses": 2}]

    async def attr_is_pull_up(self) -> bool:
        return self._pull_up

    async def attr_set_pull_up(self, value: bool) -> None:
        self._pull_up = value


class E2EPeripheral(Peripheral):
    def __init__(
        self, *, dummy: str = "", port_ids: list[str] | None = None, input_ids: list[str] | None = None, **kwargs: Any
    ) -> None:
        super().__init__(**kwargs)
        self.dummy = dummy
        self.port_ids = port_ids or []
        self.input_ids = input_ids or []

    async def make_port_args(self) -> list:
        return [{"driver": E2EPort, "id": port_id} for port_id in self.port_ids] + [
            {"driver": E2EInputPort, "id": port_id} for port_id in self.input_ids
        ]

    async def handle_enable(self) -> None:
        self.set_online(True)
