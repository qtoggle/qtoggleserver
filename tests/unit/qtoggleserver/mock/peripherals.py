from typing import Any

from qtoggleserver.core import ports as core_ports
from qtoggleserver.core.typing import NullablePortValue
from qtoggleserver.peripherals import Peripheral, PeripheralPort


class MockPeripheralPort(PeripheralPort):
    TYPE = core_ports.TYPE_BOOLEAN

    async def read_value(self) -> NullablePortValue:
        return False


class MockPeripheral(Peripheral):
    def __init__(self, *, dummy_param: str, **kwargs) -> None:
        self._dummy_param: str = dummy_param
        super().__init__(**kwargs)

    async def make_port_args(self) -> list[dict[str, Any] | type[core_ports.BasePort]]:
        return [
            {
                "driver": MockPeripheralPort,
                "id": "id1",
            },
            {
                "driver": MockPeripheralPort,
                "id": "id2",
            },
        ]


class MockSecretPeripheral(MockPeripheral):
    # `options` isn't fully described, which must not disclose the secrets
    PARAMS = {
        "password": {"sensitive": True},
        "pin": {"sensitive": True},
        "auth": {
            "type": "object",
            "properties": {"user": {"type": "string"}, "token": {"type": "string", "sensitive": True}},
        },
    }

    def __init__(
        self,
        *,
        password: str = "",
        pin: int | None = None,
        auth: dict[str, Any] | None = None,
        options: dict[str, Any] | None = None,
        **kwargs,
    ) -> None:
        super().__init__(dummy_param="", **kwargs)


def make_mock_peripheral(params: dict[str, Any] | None = None, **fields) -> MockPeripheral:
    """Create a peripheral as the loader does, so that it knows its params."""

    driver = f"{MockPeripheral.__module__}.{MockPeripheral.__name__}"
    return MockPeripheral.create(driver, fields, params or {"dummy_param": "dummy_value"})
