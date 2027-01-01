from qtoggleserver.core.references import Renames

from .base import (
    DEP_ASAP,
    DEP_DAY,
    DEP_HOUR,
    DEP_MINUTE,
    DEP_MONTH,
    DEP_SECOND,
    DEP_YEAR,
    EvalContext,
    EvalResult,
    Expression,
    Role,
)
from .exceptions import EmptyExpression
from .literalvalues import LiteralValue


__all__ = [
    "DEP_ASAP",
    "DEP_DAY",
    "DEP_HOUR",
    "DEP_MINUTE",
    "DEP_MONTH",
    "DEP_SECOND",
    "DEP_YEAR",
    "EvalContext",
    "EvalResult",
    "Expression",
    "Function",
    "Role",
    "aggregation",
    "arithmetic",
    "bitwise",
    "branching",
    "comparison",
    "date",
    "logic",
    "parse",
    "replace_references",
    "rounding",
    "sign",
    "time",
    "timeprocessing",
    "various",
]


# A time jump of more than one day will prevent the evaluation of expressions such as time-processing
TIME_JUMP_THRESHOLD = 86_400_000


def parse(self_port_id: str | None, sexpression: str, role: Role, pos: int = 1) -> Expression:
    stripped = sexpression.lstrip()
    pos += len(sexpression) - len(stripped)
    sexpression = stripped.rstrip()

    if not sexpression:
        raise EmptyExpression()

    if sexpression[0] in ("$", "@"):
        return PortExpression.parse(self_port_id, sexpression, role, pos)
    elif sexpression[0] == "#":
        return DeviceExpression.parse(self_port_id, sexpression, role, pos)
    elif "(" in sexpression or ")" in sexpression:
        return Function.parse(self_port_id, sexpression, role, pos)
    else:
        return LiteralValue.parse(self_port_id, sexpression, role, pos)


def replace_references(sexpression: str, renames: Renames, role: Role) -> str:
    """Return the text of an expression with old names replaced."""

    old_names = (*renames.port_ids, *renames.slave_names)
    if not any(name in sexpression for name in old_names):  # it may be a broken one, which isn't our concern
        return sexpression

    expression = parse(None, sexpression, role)

    return str(expression) if expression.replace_references(renames) else sexpression


from .devices import DeviceExpression
from .functions import (
    Function,
    aggregation,
    arithmetic,
    bitwise,
    branching,
    comparison,
    date,
    logic,
    rounding,
    sign,
    time,
    timeprocessing,
    various,
)
from .ports import PortExpression
