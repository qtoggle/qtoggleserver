import abc

from typing import Any

from qtoggleserver import persist
from qtoggleserver.core import ports as core_ports
from qtoggleserver.core.drivers import InvalidParamError
from qtoggleserver.peripherals import Peripheral, PeripheralPort


NO_ATTRDEF = {
    "type": "number",
    "display_name": "GPIO Number",
    "integer": True,
    "min": 0,
    "required": True,
}
OUTPUT_ATTRDEF = {
    "type": "boolean",
    "display_name": "Is Output",
    "description": "The direction of the GPIO. By default, it stays as it is.",
    "nullable": True,
}
PULL_ATTRDEF = {
    "type": "string",
    "display_name": "Pull Mode",
    "description": "The internal pull resistor to use for an input.",
    "choices": [
        {"value": "off", "display_name": "Off"},
        {"value": "up", "display_name": "Pull-up"},
        {"value": "down", "display_name": "Pull-down"},
    ],
    "default": "off",
}
INITIAL_VALUE_ATTRDEF = {
    "type": "boolean",
    "display_name": "Initial Value",
    "description": "The value that an output gets when the server starts or when the port is enabled.",
    "nullable": True,
}


class GPIOPort(PeripheralPort, metaclass=abc.ABCMeta):
    TYPE = core_ports.TYPE_BOOLEAN
    READ_EXPIRE = False  # reading a GPIO doesn't depend on another device

    def __init__(
        self,
        *,
        no: int,
        output: bool | None = None,
        initial_value: bool | None = None,
        pull: str = "off",
        **kwargs,
    ) -> None:
        self._no: int = no
        self._output: bool | None = output
        self._initial_value: bool | None = initial_value
        self._pull: str = pull

        super().__init__(**kwargs)

    async def handle_enable(self) -> None:
        await self.open()

        # Changing one port of a peripheral replaces them all, but the other GPIOs must keep their values
        settings = (self._output, self._initial_value, self._pull)
        if not self.get_peripheral().is_set_up_with(self._no, settings):
            await self.configure(self._output if self._output is not None else await self.is_output())
            self.get_peripheral().remember_setup(self._no, settings)

        await super().handle_enable()

    async def handle_disable(self) -> None:
        self.get_peripheral().forget_setup(self._no)
        await super().handle_disable()

    async def attr_is_writable(self) -> bool:
        return self._output if self._output is not None else await self.is_output()

    async def open(self) -> None:
        """Get access to the GPIO, without changing it."""

    @abc.abstractmethod
    async def configure(self, output: bool) -> None:
        """Set the direction of the GPIO, along with its initial value or its pull."""

    @abc.abstractmethod
    async def is_output(self) -> bool:
        """Tell the current direction of the GPIO, which may not be open yet."""


class GPIOPeripheral(Peripheral, metaclass=abc.ABCMeta):
    PORT_CLASS: type[GPIOPort]

    # What users may set for each port
    PORT_PROPERTIES = {"no": NO_ATTRDEF, "output": OUTPUT_ATTRDEF, "initial_value": INITIAL_VALUE_ATTRDEF}

    PARAMS = {
        "ports": {
            "type": "object",
            "display_name": "Ports",
            "group": "Ports",
            "order": 200,
            "keys": {"type": "string", "display_name": "Port ID", "pattern": core_ports.ID_PATTERN},
            "values": lambda cls: {"type": "object", "properties": cls.PORT_PROPERTIES},
        },
    }

    def __init__(self, *, ports: dict[str, dict[str, Any]], **kwargs) -> None:
        super().__init__(**kwargs)

        numbers = [details["no"] for details in ports.values()]
        if len(numbers) != len(set(numbers)):
            raise InvalidParamError("invalid", "ports")

        self._port_details: dict[str, dict[str, Any]] = ports

        # What each GPIO was last set up with, by number
        self._applied_settings: dict[int, tuple] = {}

    def take_over(self, old: Peripheral) -> None:
        if type(old) is type(self):
            numbers = {details["no"] for details in self._port_details.values()}
            self._applied_settings = {no: s for no, s in old._applied_settings.items() if no in numbers}

    def is_set_up_with(self, no: int, settings: tuple) -> bool:
        return self._applied_settings.get(no) == settings

    def remember_setup(self, no: int, settings: tuple) -> None:
        self._applied_settings[no] = settings

    def forget_setup(self, no: int) -> None:
        self._applied_settings.pop(no, None)

    async def make_port_args(self) -> list[dict[str, Any]]:
        return [{"driver": self.PORT_CLASS, "id": id_, **details} for id_, details in self._port_details.items()]

    async def handle_enable(self) -> None:
        await super().handle_enable()
        self.set_online(True)

    # COMPAT: for config files of servers < 0.44
    @classmethod
    async def convert_config_ports(cls, entries: list[dict[str, Any]]) -> dict[str, Any]:
        ports = {}
        for entry in entries:
            id_ = f"gpio{entry['no']}"
            value = entry.get("def_value")

            # The direction and the pull were attributes, whose saved values came before those in the config file. The
            # saved direction of a disabled port may not be the one it would get when enabled, so it doesn't count.
            attrs = await persist.get(core_ports.BasePort.PERSIST_COLLECTION, id_) or {}
            output = entry.get("def_output")
            if attrs.get("enabled"):
                output = attrs.get("output", output)

            details = {
                "no": entry["no"],
                "output": output,
                "initial_value": value,
                "pull": attrs.get("pull") or ("off" if value is None else "up" if value else "down"),
            }
            ports[id_] = {n: v for n, v in details.items() if n in cls.PORT_PROPERTIES and v is not None}

        return {"ports": ports}
