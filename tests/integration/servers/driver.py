from qtoggleserver.core import ports as core_ports
from qtoggleserver.peripherals import Peripheral, PeripheralPort


class SwitchPort(PeripheralPort):
    TYPE = core_ports.TYPE_BOOLEAN
    WRITABLE = True

    def __init__(self, **kwargs) -> None:
        self._state = True
        super().__init__(**kwargs)

    async def read_value(self) -> bool:
        return self._state

    async def write_value(self, value: bool) -> None:
        self._state = value


class Switches(Peripheral):
    """A peripheral with the ports that its params tell, which needs no hardware."""

    def __init__(self, *, port_ids: list[str], **kwargs) -> None:
        super().__init__(**kwargs)
        self._port_ids = port_ids

    async def make_port_args(self) -> list:
        return [{"driver": SwitchPort, "id": id_} for id_ in self._port_ids]

    async def handle_enable(self) -> None:
        self.set_online(True)
