"""A peripheral for the end-to-end tests: it needs no hardware, and has the boolean ports named in `port_ids` and
`input_ids`."""

from typing import Any

from qtoggleserver.core import ports as core_ports
from qtoggleserver.core.typing import NullablePortValue
from qtoggleserver.peripherals import Peripheral, PeripheralPort


SCALAR = {"type": "union", "variants": [{"type": "boolean"}, {"type": "number"}, {"type": "string"}]}


class E2EPort(PeripheralPort):
    TYPE = core_ports.TYPE_BOOLEAN

    async def read_value(self) -> NullablePortValue:
        return False


class E2EInputPort(E2EPort):
    """A port with a group of its own, placed between the General and Details groups, and nested attributes."""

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
            "modifiable": False,
            "group": "input pins",
            "order": 160,
        },
        "request": {
            "display_name": "Request",
            "type": "object",
            "properties": {
                "url": {"type": "string", "display_name": "URL", "required": True, "min": 1},
                "method": {"type": "string", "choices": [{"value": "GET"}, {"value": "POST"}]},
                "timeout": {"type": "number", "integer": True, "min": 1, "max": 60},
                "verify": {"type": "boolean"},
                "headers": {"type": "object", "values": {"type": "string"}, "keys": {"type": "string", "max": 16}},
                "codes": {"type": "list", "items": {"type": "number", "integer": True}, "unique": True},
                "events": {"type": "list", "items": {"type": "string", "choices": [{"value": "a"}, {"value": "b"}]}},
                "auth": {
                    "type": "object",
                    "properties": {
                        "username": {"type": "string", "required": True, "min": 1},
                        "basic": {"type": "boolean", "required": True},
                    },
                },
            },
            "modifiable": True,
            "group": "input pins",
            "order": 170,
        },
        "limits": {
            "display_name": "Limits",
            "type": "object",
            "properties": {
                "proxy": {"type": "string", "required": True, "nullable": True, "min": 3},
                "timeout": {"type": "number", "integer": True, "min": 1, "nullable": True, "default": 10},
                "delay": {"type": "number", "nullable": True},
                "method": {
                    "type": "string",
                    "choices": [{"value": "GET", "display_name": "Get"}, {"value": "POST"}],
                    "nullable": True,
                    "default": "GET",
                },
                "verify": {"type": "boolean", "default": True},
                "codes": {"type": "list", "items": {"type": "number"}, "nullable": True, "default": [200, 204]},
                "auth": {
                    "type": "object",
                    "required": True,
                    "nullable": True,
                    "properties": {"username": {"type": "string", "required": True, "min": 1}},
                },
            },
            "modifiable": True,
            "group": "input pins",
            "order": 175,
        },
        # Shaped like the driver params that accept more than one type
        "mixed": {
            "display_name": "Mixed",
            "type": "object",
            "properties": {
                "address": {
                    "type": "union",
                    "variants": [
                        {"type": "number", "integer": True, "min": 0, "max": 65535},
                        {"type": "string", "pattern": "^0x[0-9a-fA-F]{1,4}$"},
                    ],
                    "required": True,
                },
                "skip": {
                    "type": "union",
                    "variants": [{"type": "boolean"}, {"type": "number", "display_name": "Seconds"}],
                    "default": True,
                },
                "codes": {"type": "list", "items": SCALAR},
                "filter": {
                    "type": "object",
                    "values": {"type": "union", "variants": [*SCALAR["variants"], {"type": "list", "items": SCALAR}]},
                },
            },
            "modifiable": True,
            "group": "input pins",
            "order": 178,
        },
        # Shaped like the ports of a generic HTTP client, with a list of objects deep inside.
        "endpoints": {
            "display_name": "Endpoints",
            "type": "object",
            "keys": {"type": "string", "display_name": "ID", "pattern": "^[a-z_]+$"},
            "values": {
                "type": "object",
                "properties": {
                    "type": {
                        "type": "string",
                        "choices": [{"value": "boolean"}, {"value": "number"}],
                        "required": True,
                    },
                    "read": {
                        "type": "object",
                        "properties": {
                            "url": {"type": "string", "display_name": "URL", "required": True, "min": 1},
                            "headers": {"type": "object", "values": {"type": "string"}},
                            "steps": {
                                "type": "list",
                                "items": {
                                    "type": "object",
                                    "properties": {
                                        "wait": {"type": "boolean"},
                                        "path": {"type": "string", "required": True, "min": 1},
                                        "codes": {"type": "list", "items": {"type": "number", "integer": True}},
                                    },
                                },
                            },
                        },
                    },
                },
            },
            "modifiable": True,
            "group": "input pins",
            "order": 180,
        },
    }

    _pull_up = False
    _gestures = [{"presses": 2}]
    _endpoints = {"power": {"type": "boolean"}, "level": {"type": "number", "read": {"url": "http://b"}}}
    _mixed = {"address": 16, "filter": {"enabled": True}}
    _limits = {"proxy": None, "auth": None}
    _request = {"url": "http://a", "headers": {"Accept": "text/plain"}}

    async def attr_is_pull_up(self) -> bool:
        return self._pull_up

    async def attr_set_pull_up(self, value: bool) -> None:
        self._pull_up = value

    async def attr_set_request(self, value: dict[str, Any]) -> None:
        self._request = value

    async def attr_set_mixed(self, value: dict[str, Any]) -> None:
        self._mixed = value

    async def attr_set_limits(self, value: dict[str, Any]) -> None:
        self._limits = value

    async def attr_set_endpoints(self, value: dict[str, Any]) -> None:
        self._endpoints = value


class E2EPeripheral(Peripheral):
    PARAMS = {"password": {"sensitive": True}}

    def __init__(
        self,
        *,
        dummy: str = "",
        password: str = "",
        port_ids: list[str] | None = None,
        input_ids: list[str] | None = None,
        **kwargs: Any,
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


class E2EMeter(E2EPeripheral):
    """A driver whose params are shaped like those of the real ones."""

    DISPLAY_NAME = "E2E Meter"
    DESCRIPTION = "Reads a meter that does not exist."

    PARAMS = {
        "host": {"display_name": "Host", "min": 1, "group": "Connection", "order": 10},
        "tcp_port": {"display_name": "TCP Port", "min": 1, "max": 65535, "group": "Connection", "order": 20},
        "password": {"display_name": "Password", "group": "Connection", "order": 30},
        "dummy": {"display_name": "Dummy", "group": "Connection", "order": 40},
        "body": {"display_name": "Body", "group": "Connection", "order": 50},
        "ports": {
            "type": "object",
            "display_name": "Ports",
            "group": "Ports",
            "order": 100,
            "keys": {"type": "string", "display_name": "Port ID", "pattern": core_ports.ID_PATTERN},
            "values": {
                "type": "object",
                "properties": {
                    "reg": {
                        "type": "string",
                        "display_name": "Register",
                        "choices": [
                            {"value": "r1", "display_name": "Register 1"},
                            {"value": "r2", "display_name": "Register 2"},
                        ],
                        "required": True,
                    },
                    "factor": {"type": "number", "display_name": "Factor", "default": 1},
                },
            },
        },
        "port_ids": None,
        "input_ids": None,
    }

    def __init__(
        self, *, host: str, tcp_port: int = 502, body: Any = None, ports: dict[str, dict[str, Any]], **kwargs: Any
    ) -> None:
        super().__init__(port_ids=list(ports), **kwargs)
