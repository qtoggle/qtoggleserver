import logging

from qtoggleserver import persist
from qtoggleserver.core import ports as core_ports
from qtoggleserver.core.typing import GenericJSONDict, GenericJSONList, NullablePortValue, PortValue, PortValueChoices


logger = logging.getLogger(__name__)

_vport_args: dict[str, GenericJSONDict] = {}


class VirtualPort(core_ports.Port):
    WRITABLE = True
    WRITE_RETRY = False  # writing a virtual port can't fail
    ENFORCE_VALUE = False  # its value is never changed by anything but a write

    def __init__(
        self,
        id_: str,
        type_: str,
        min_: float | None,
        max_: float | None,
        integer: bool | None,
        step: float | None,
        choices: PortValueChoices | None,
    ) -> None:
        super().__init__(id_)

        self._type = type_
        self._min: float | None = min_
        self._max: float | None = max_
        self._integer: bool | None = integer
        self._step: float | None = step
        self._choices: PortValueChoices | None = choices
        self._virtual_value: NullablePortValue = None

        self._value = None

    def is_integer(self) -> bool:
        return bool(self._integer)

    def attr_is_virtual(self) -> bool:
        return True

    async def read_value(self) -> NullablePortValue:
        return self._virtual_value

    async def write_value(self, value: PortValue) -> None:
        self._virtual_value = value

    async def to_persisted(self) -> GenericJSONDict:
        data = await super().to_persisted()
        data["virtual_value"] = self._virtual_value

        return data

    async def from_persisted(self, data: GenericJSONDict) -> None:
        self._virtual_value = data.get("virtual_value")
        await super().from_persisted(data)


async def add(
    id_: str,
    type_: str,
    min_: float | None,
    max_: float | None,
    integer: bool | None,
    step: float | None,
    choices: PortValueChoices | None,
) -> None:
    settings = {
        "id": id_,
        "type": type_,
        "min": min_,
        "max": max_,
        "integer": integer,
        "step": step,
        "choices": choices,
    }

    _vport_args[id_] = settings

    logger.debug("saving virtual port settings for %s", id_)
    await persist.replace("vports", id_, settings)


async def remove(port_id: str) -> None:
    _vport_args.pop(port_id, None)
    logger.debug("removing virtual port settings for %s", port_id)
    await persist.remove("vports", filt={"id": port_id})


def all_port_args() -> GenericJSONList:
    return [{"driver": VirtualPort, "id_": port_id, **args} for port_id, args in _vport_args.items()]


async def init() -> None:
    for entry in await persist.query("vports"):
        _vport_args[entry["id"]] = {
            "type_": entry.get("type") or core_ports.TYPE_NUMBER,
            "min_": entry.get("min"),
            "max_": entry.get("max"),
            "integer": entry.get("integer"),
            "step": entry.get("step"),
            "choices": entry.get("choices"),
        }

        logger.debug("loaded virtual port settings for %s", entry["id"])

    port_args = all_port_args()
    try:
        await core_ports.load(port_args)
    except core_ports.PortLoadErrors as ple:
        for i, error in ple.errors.items():
            logger.error("failed to load virtual port %s", port_args[i]["id_"], exc_info=error)


async def reset() -> None:
    logger.debug("clearing virtual ports persisted data")
    await persist.remove("vports")
