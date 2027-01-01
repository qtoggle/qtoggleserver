import abc
import math

from enum import IntEnum

from qtoggleserver.core.references import Renames
from qtoggleserver.core.typing import Attributes, NullablePortValue

from .exceptions import ExpressionEvalException, NonFiniteValue


DEP_ASAP = "asap"
DEP_SECOND = "second"
DEP_MINUTE = "minute"
DEP_HOUR = "hour"
DEP_DAY = "day"
DEP_MONTH = "month"
DEP_YEAR = "year"

# Port attributes whose transition, in either direction, changes whether a port's value is available. Kept here so
# that the evaluation path and the dep-tracking handler can't drift apart.
VALUE_AVAILABILITY_ATTRS = ("enabled", "online")


class Role(IntEnum):
    """Available expression roles."""

    VALUE = 1
    TRANSFORM_READ = 2
    TRANSFORM_WRITE = 3
    FILTER = 4


class Expression(metaclass=abc.ABCMeta):
    def __init__(self, role: Role) -> None:
        self.role: Role = role
        self._asap_eval_paused_until_ms: int = 0
        self._cached_deps: set[str] | None = None
        self._previous_result: NullablePortValue = None

    def pause_asap_eval(self, pause_until_ms: int = 0) -> None:
        self._asap_eval_paused_until_ms = pause_until_ms or int(1e13)

    def is_asap_eval_paused(self, now_ms: int) -> bool:
        return now_ms < self._asap_eval_paused_until_ms

    def update_result(self, result: NullablePortValue) -> bool:
        """Update the result to an available one, as converted by its port, and return whether it has changed."""

        changed = result != self._previous_result
        self._previous_result = result

        return changed

    async def eval(self, context: EvalContext) -> EvalResult:
        self._asap_eval_paused_until_ms = 0
        try:
            result = await self._eval(context)
            # Infinity and NaN are not valid port values, and a NaN result would never equal the previous one
            if isinstance(result, float) and not math.isfinite(result):
                raise NonFiniteValue()

            return result
        except ExpressionEvalException:
            # Pause expression evaluation for 1 second, as it's very unlikely that the expression become available or
            # fixed within a second. This is a small speed optimization for expressions that depend on millisecond.
            self.pause_asap_eval(context.now_ms + 1000)
            raise

    @abc.abstractmethod
    async def _eval(self, context: EvalContext) -> EvalResult:
        raise NotImplementedError()

    def get_deps(self) -> set[str]:
        """
        Return a set with all dependencies of this expression.
        Each dependency is a string and, depending on its format denotes a different type of dependency:
         - If string starts with `$`, the dep is a port value or port attribute dependency; going further, we have:
            - `$port_id` - dependency on the corresponding port's value
            - `$port_id:` - dependency on the corresponding port's attributes
         - If string starts with `#`, the dep is a device attribute dependency; going further, we have:
            - `#:` - dependency on (main) device attributes
            - `#slave_name:` - dependency on the corresponding slave's attributes
         - One of the `DEP_*` constants (e.g. `DEP_YEAR` or `"year"`) indicates a time dependency
        """

        if self._cached_deps is None:
            self._cached_deps = self._get_deps()
        return self._cached_deps

    def _get_deps(self) -> set[str]:
        return set()

    def invalidate_deps(self) -> None:
        """Forget the cached dependencies, after something that they come from has changed."""

        self._cached_deps = None

    def replace_references(self, renames: Renames) -> bool:
        """Replace old names, without losing the state of functions. Tell if anything has changed."""

        return False

    @staticmethod
    @abc.abstractmethod
    def parse(self_port_id: str | None, sexpression: str, role: Role, pos: int) -> Expression:
        raise NotImplementedError()


class EvalContext:
    def __init__(
        self,
        port_values: dict[str, NullablePortValue] | None = None,
        port_read_values: dict[str, NullablePortValue] | None = None,
        port_written_values: dict[str, NullablePortValue] | None = None,
        port_attrs: dict[str, Attributes] | None = None,
        device_attrs: Attributes | None = None,
        now_ms: int = 0,
    ) -> None:
        self.port_values: dict[str, NullablePortValue] = port_values or {}
        self.port_read_values: dict[str, NullablePortValue] = port_read_values or {}
        self.port_written_values: dict[str, NullablePortValue] = port_written_values or {}
        self.port_attrs: dict[str, Attributes] = port_attrs or {}
        self.device_attrs: Attributes = device_attrs or {}
        self.now_ms: int = now_ms
        self.timestamp: int = now_ms // 1000

    def get_value_unavailable_attr(self, port_id: str) -> str | None:
        """Return the availability attribute that makes a port's value unavailable, or `None` if it is available. A
        missing attribute means the port has no such state, so it counts as available."""

        attrs = self.port_attrs.get(port_id, {})
        for attr_name in VALUE_AVAILABILITY_ATTRS:
            if attrs.get(attr_name, True) is False:
                return attr_name

        return None

    def is_port_value_available(self, port_id: str) -> bool:
        return self.get_value_unavailable_attr(port_id) is None


type EvalResult = int | float | str
