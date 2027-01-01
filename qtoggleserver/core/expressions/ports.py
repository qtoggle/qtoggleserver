import abc
import enum
import re

from qtoggleserver.core import ports as core_ports
from qtoggleserver.core.references import Renames
from qtoggleserver.core.typing import NullablePortValue

from .base import EvalContext, EvalResult, Expression, Role
from .exceptions import (
    DisabledPort,
    OfflinePort,
    PortAttrUnavailable,
    PortValueUnavailable,
    TransformNotSupported,
    UnexpectedCharacter,
    UnknownPortId,
)


_TRANSFORM_ROLES = (Role.TRANSFORM_READ, Role.TRANSFORM_WRITE)

# Maps each availability attribute to the error raised when it makes a port's value unavailable
_UNAVAILABLE_ATTR_EXCEPTIONS = {"enabled": DisabledPort, "online": OfflinePort}


class PortExpression(Expression, metaclass=abc.ABCMeta):
    def __init__(self, port_id: str, prefix: str, role: Role, attr_name: str | None = None) -> None:
        super().__init__(role)

        self.port_id: str = port_id
        self.attr_name: str | None = attr_name
        self.prefix: str = prefix
        self._cached_port: core_ports.BasePort | None = None

    def get_port(self) -> core_ports.BasePort | None:
        # TODO: test what happens if a port is removed; do we need this `is_removed` check?
        port = self._cached_port
        if port is None or port.is_removed():
            port = core_ports.get(self.port_id)
            self._cached_port = port
        return port

    def replace_references(self, renames: Renames) -> bool:
        new_id = renames.port_ids.get(self.port_id)
        if not new_id:
            return False

        self.port_id = new_id
        self._cached_port = None
        self._cached_deps = None

        return True

    @staticmethod
    def parse(self_port_id: str | None, sexpression: str, role: Role, pos: int) -> Expression:
        stripped = sexpression.lstrip()
        pos += len(sexpression) - len(stripped)
        sexpression = stripped.rstrip()

        prefix = sexpression[0]
        sub_sexpression = sexpression[1:]

        if sub_sexpression:
            parts = sub_sexpression.split(":", 1)
            if len(parts) == 2:  # port attribute
                port_id, attr_name = parts
                m = re.search(r"[^a-zA-Z0-9_.-]", port_id)
                if m:
                    p = m.start()
                    raise UnexpectedCharacter(port_id[p], p + pos + 2)
                m = re.search(r"[^a-zA-Z0-9_-]", attr_name)
                if m:
                    p = m.start()
                    raise UnexpectedCharacter(attr_name[p], p + pos + len(port_id) + 2)

                if prefix == "$":
                    if role in _TRANSFORM_ROLES:
                        raise TransformNotSupported(sexpression, pos)
                    if port_id:
                        return PortAttr(port_id, prefix, role, attr_name)
                    else:
                        return SelfPortAttr(self_port_id, prefix, role, attr_name)
                else:
                    raise UnexpectedCharacter(prefix, pos)
            else:
                port_id = sub_sexpression
                kind = PortValueKind.LAST
                if prefix == "$" and port_id[-1] in "?!":  # `$port_id?`, `$port_id!`, `$?` or `$!`
                    kind = PortValueKind(port_id[-1])
                    port_id = port_id[:-1]

                m = re.search(r"[^a-zA-Z0-9_.-]", port_id)
                if m:
                    p = m.start()
                    raise UnexpectedCharacter(sub_sexpression[p], p + pos + 2)

                if prefix == "$":
                    if role in _TRANSFORM_ROLES:  # only a plain `$`, even for the port's own id
                        raise TransformNotSupported(sexpression, pos=pos)
                    if not port_id:
                        return SelfPortValue(self_port_id, prefix, role, kind)
                    return PortValue(port_id, prefix, role, kind)
                elif prefix == "@":
                    if role in _TRANSFORM_ROLES:
                        raise TransformNotSupported(sexpression, pos)
                    return PortRef(port_id, prefix, role)
                else:
                    raise UnexpectedCharacter(prefix, pos)
        else:
            if prefix == "$":
                return SelfPortValue(self_port_id, prefix, role)
            elif prefix == "@":
                if role in _TRANSFORM_ROLES:
                    raise TransformNotSupported(sexpression, pos)
                return SelfPortRef(self_port_id, prefix, role)
            else:
                raise UnexpectedCharacter(prefix, pos)


class PortValueKind(enum.Enum):
    """Which of a port's values a port value expression refers to; the value is the suffix after the port id."""

    LAST = ""
    LAST_READ = "?"
    LAST_WRITTEN = "!"


class PortValue(PortExpression):
    def __init__(self, port_id: str, prefix: str, role: Role, kind: PortValueKind = PortValueKind.LAST) -> None:
        super().__init__(port_id, prefix, role)

        self.kind: PortValueKind = kind

    def __str__(self) -> str:
        return f"{self.prefix}{self.port_id}{self.kind.value}"

    def _get_deps(self) -> set[str]:
        return {f"${self.port_id}{self.kind.value}"}

    def _get_value(self, context: EvalContext) -> NullablePortValue:
        if self.kind is PortValueKind.LAST_READ:
            return context.port_read_values.get(self.port_id)
        elif self.kind is PortValueKind.LAST_WRITTEN:
            return context.port_written_values.get(self.port_id)
        else:
            return context.port_values.get(self.port_id)

    async def _eval(self, context: EvalContext) -> EvalResult:
        port = self.get_port()
        if not port:
            raise UnknownPortId(self.port_id)

        # Contexts built for transform expressions carry no attributes, so this check only applies to value
        # expressions, where the context is always complete.
        unavailable_attr = context.get_value_unavailable_attr(self.port_id)
        if unavailable_attr:
            raise _UNAVAILABLE_ATTR_EXCEPTIONS.get(unavailable_attr, PortValueUnavailable)(self.port_id)

        value = self._get_value(context)
        if value is None:
            raise PortValueUnavailable(self.port_id)

        return value


class SelfPortValue(PortValue):
    def __str__(self) -> str:
        return f"{self.prefix}{self.kind.value}"

    def _get_deps(self) -> set[str]:
        # Like `IGNCHG($)`, so that a value written by the expression never triggers its next evaluation
        return set()


class PortRef(PortExpression):
    def __str__(self) -> str:
        return f"{self.prefix}{self.port_id}"

    async def _eval(self, context: EvalContext) -> EvalResult:
        port = self.get_port()
        if not port:
            raise UnknownPortId(self.port_id)

        return port.get_id()


class SelfPortRef(PortRef):
    def __str__(self) -> str:
        return self.prefix


class PortAttr(PortExpression):
    def __str__(self) -> str:
        return f"{self.prefix}{self.port_id}:{self.attr_name}"

    def _get_deps(self) -> set[str]:
        return {f"${self.port_id}:"}

    async def _eval(self, context: EvalContext) -> EvalResult:
        port = self.get_port()
        if not port:
            raise UnknownPortId(self.port_id)

        value = context.port_attrs.get(self.port_id, {}).get(self.attr_name)
        if value is None:
            raise PortAttrUnavailable(self.port_id, self.attr_name or "")
        if not isinstance(value, (int, float)):  # this includes `bool`
            value = int(bool(value))

        return value


class SelfPortAttr(PortAttr):
    def __str__(self) -> str:
        return f"{self.prefix}:{self.attr_name}"
