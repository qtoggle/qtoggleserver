import abc
import asyncio
import contextlib
import copy
import inspect
import logging
import re
import time

from collections import deque
from collections.abc import AsyncIterator, Awaitable, Callable, Iterator, ValuesView
from typing import Any, NamedTuple, Self

from qtoggleserver import persist
from qtoggleserver.conf import settings
from qtoggleserver.core import attrdefs as core_attrdefs
from qtoggleserver.core import events as core_events
from qtoggleserver.core import expressions as core_expressions
from qtoggleserver.core import history as core_history
from qtoggleserver.core import port_prefixes
from qtoggleserver.core import references as core_references
from qtoggleserver.core.expressions import EvalContext
from qtoggleserver.core.expressions import exceptions as expressions_exceptions
from qtoggleserver.core.references import Renames
from qtoggleserver.core.typing import (
    Attribute,
    AttributeDefinitions,
    Attributes,
    GenericJSONDict,
    NullablePortValue,
    PortValue,
)
from qtoggleserver.utils import asyncio as asyncio_utils
from qtoggleserver.utils import dynload as dynload_utils
from qtoggleserver.utils import json as json_utils
from qtoggleserver.utils import logging as logging_utils
from qtoggleserver.utils import sequence as sequence_utils
from qtoggleserver.utils.debounced import Debounced
from qtoggleserver.utils.misc import append_traceback, stack_to_traceback


TYPE_BOOLEAN = "boolean"
TYPE_NUMBER = "number"

# The spec allows port ids of up to 256 characters, more than the general field name limit of 64
ID_PATTERN = r"^[a-zA-Z_][a-zA-Z0-9_.-]{0,255}$"

logger = logging.getLogger(__name__)

_ports_by_id: dict[str, BasePort] = {}
_save_loop_task: asyncio.Task | None = None


def _attrdef_unit_enabled(port: BasePort) -> bool:
    return port.get_type() == TYPE_NUMBER


DEFAULT_WRITE_RETRY_INTERVAL = 1000  # milliseconds


async def _attrdef_write_retry_enabled(port: BasePort) -> bool:
    return port.WRITE_RETRY and await port.is_writable()


async def _attrdef_enforce_value_enabled(port: BasePort) -> bool:
    return port.ENFORCE_VALUE and await port.is_writable()


def _attrdef_read_expire_enabled(port: BasePort) -> bool:
    return port.READ_EXPIRE


# How many previous ids a port keeps at most
_MAX_OLD_IDS = 20


def _filter_old_ids(old_ids: list[tuple[str, int]]) -> list[tuple[str, int]]:
    """Leave out the previous ids that are too old or too many. Each one comes with the time of its rename, in
    seconds."""

    min_time = time.time() - settings.core.old_port_ids_retention

    return [(id_, time_) for id_, time_ in old_ids if time_ > min_time][-_MAX_OLD_IDS:]


# Longest wait between two expiry checks, so that a jump of the system clock delays a check by this much at most
_EXPIRE_CHECK_MAX_DELAY = 600
# Shortest wait, so that a check that runs right on the deadline doesn't keep re-arming without a delay
_EXPIRE_CHECK_MIN_DELAY = 0.1

STANDARD_ATTRDEFS = {
    "id": {"type": "string"},
    "display_name": {"type": "string", "modifiable": True, "max": 64},
    "type": {
        "type": "string",
        "choices": [{"value": "boolean", "display_name": "Boolean"}, {"value": "number", "display_name": "Number"}],
    },
    "unit": {"type": "string", "modifiable": True, "max": 16, "_enabled": _attrdef_unit_enabled},
    "writable": {"type": "boolean"},
    "enabled": {"type": "boolean", "modifiable": True},
    "min": {"type": "number"},
    "max": {"type": "number"},
    "integer": {"type": "boolean"},
    "step": {"type": "number"},
    "choices": {
        "type": "list",
        "items": {
            "type": "object",
            "properties": {
                "value": {"type": "number", "required": True},
                "display_name": {"type": "string", "max": 64},
            },
        },
    },
    "tag": {
        "type": "string",
        "modifiable": True,
        "max": 64,
    },
    "expression": {"type": "string", "modifiable": True},
    "transform_read": {"type": "string", "modifiable": True},
    "transform_write": {"type": "string", "modifiable": True},
    "internal": {"type": "boolean", "modifiable": True},
    "old_ids": {"type": "list", "items": {"type": "string"}},
    "virtual": {"type": "boolean"},
    "online": {"type": "boolean"},
    "last_read": {"type": "number", "integer": True, "_enabled": _attrdef_read_expire_enabled},
    "expires": {
        "type": "number",
        "integer": True,
        "min": 0,
        "max": 2147483647,
        "modifiable": True,
        "_enabled": _attrdef_read_expire_enabled,
    },
    "history_interval": {
        "type": "number",
        "integer": True,
        "min": -1,
        "max": 2147483647,
        "modifiable": True,
        "_enabled": lambda p: core_history.is_enabled(),
    },
    "history_retention": {
        "type": "number",
        "integer": True,
        "min": 0,
        "max": 2147483647,
        "modifiable": True,
        "_enabled": lambda p: core_history.is_enabled(),
    },
    "write_retry_count": {
        "type": "number",
        "integer": True,
        "min": 0,
        "max": 100,
        "modifiable": True,
        "_enabled": _attrdef_write_retry_enabled,
    },
    "write_retry_interval": {
        "type": "number",
        "integer": True,
        "min": 0,
        "max": 3600000,
        "modifiable": True,
        "_enabled": _attrdef_write_retry_enabled,
    },
    "enforce_value": {
        "type": "boolean",
        "modifiable": True,
        "_enabled": _attrdef_enforce_value_enabled,
    },
}


class PortError(Exception):
    pass


class PortLoadError(PortError):
    pass


class DuplicatePort(PortLoadError):
    def __init__(self, port_id: str) -> None:
        self.port_id: str = port_id

        super().__init__(f"A port with id {port_id} already exists")


class ReservedPort(DuplicatePort):
    def __init__(self, port_id: str, prefix: str, owner: object) -> None:
        super().__init__(port_id)
        self.args = (f"Port id {port_id} is reserved for {owner}",)
        self.prefix: str = prefix


class PortLoadErrors(Exception):
    """An exception class to wrap errors for multiple ports at once coming from a list of port arguments. Each key in
    the `errors` dict represents the position in the list of port arguments."""

    def __init__(self, errors: dict[int, Exception]) -> None:
        self.errors: dict[int, Exception] = errors


class PortReadError(PortError):
    pass


class PortWriteError(PortError):
    pass


class PortDisabled(PortWriteError):
    pass


class SkipRead(PortReadError):
    pass


class InvalidAttributeValue(PortError):
    def __init__(self, attr: str, details: GenericJSONDict | None = None) -> None:
        self.attr: str = attr
        self.details: GenericJSONDict | None = details

        super().__init__(attr)


class PortTimeout(PortError):
    pass


class WriteRequest(NamedTuple):
    """An entry in a port's write queue, optionally carrying a future to be resolved with the result of
    (or exception raised by) the corresponding `transform_and_write_value()` call."""

    value: PortValue
    future: asyncio.Future | None = None


class BasePort(logging_utils.LoggableMixin, metaclass=abc.ABCMeta):
    PERSIST_COLLECTION = "ports"

    DISPLAY_NAME = None
    TYPE = TYPE_BOOLEAN
    WRITABLE = False
    UNIT = ""
    TAG = ""
    CHOICES = None
    MIN = None
    MAX = None
    INTEGER = False
    STEP = None
    INTERNAL = False

    WRITE_QUEUE_SIZE = 16

    # Set to `False` for ports whose driver can't tell when a write fails, as retries would never start
    WRITE_RETRY = True

    # Set to `False` for ports that must never have their value enforced
    ENFORCE_VALUE = True

    # Set to `True` for ports whose reads may stop succeeding, so that their value can expire. Such ports must report
    # `online` as `false` while `is_expired()`.
    READ_EXPIRE = False

    STANDARD_ATTRDEFS = STANDARD_ATTRDEFS

    ADDITIONAL_ATTRDEFS = {}
    """
    ADDITIONAL_ATTRDEFS = {
        'attr1': {
            'display_name': 'Some Attribute Display Name',
            'description': 'Some attribute description',
            'type': 'number',
            'modifiable': True,
            'pattern': '^.*$',
            'unit': 'seconds',
            'min': 1,
            'max': 100,
            'integer': True,
            'step': 5,
            'choices': [
                {'value': 2, 'display_name': 'Two'},
                {'value': 4, 'display_name': 'Four'}
            ]
        },
        ...
    }"""

    def __init__(self, port_id: str) -> None:
        logging_utils.LoggableMixin.__init__(self, port_id, logger)

        self._id: str = port_id
        self._display_name: str | None = self.DISPLAY_NAME
        self._type: str = self.TYPE
        self._writable: bool = self.WRITABLE
        self._enabled: bool = False
        self._unit: str | None = self.UNIT
        self._tag: str = self.TAG
        self._choices: list[dict[str, str | int]] | None = self.CHOICES
        self._min: int | float | None = self.MIN
        self._max: int | float | None = self.MAX
        self._integer: bool = self.INTEGER
        self._step: int | float | None = self.STEP
        self._internal: bool = self.INTERNAL

        self._sequence: sequence_utils.Sequence | None = None
        self._expression: core_expressions.Expression | None = None
        self._transform_read: core_expressions.Expression | None = None
        self._transform_write: core_expressions.Expression | None = None

        self._history_interval: int = 0
        self._history_retention: int = 0
        self._history_last_timestamp: int = 0

        self._expires: int = 0
        # The expiry state consumers were last told about, used to tell when it changes
        self._expired: bool = False
        self._expire_timer: asyncio.TimerHandle | None = None

        self._write_retry_count: int = 0
        self._write_retry_interval: int = DEFAULT_WRITE_RETRY_INTERVAL
        self._enforce_value: bool = False
        # Set after a write fails for good, so that enforcing doesn't write a value older than the newest request
        self._enforce_value_paused: bool = False

        # Set while waiting to retry a write, so that disabling the port can stop the wait
        self._write_retry_wakeup: asyncio.Event | None = None

        # Previous ids, oldest first, along with the times of the renames
        self._old_ids_times: list[tuple[str, int]] = []

        # Attributes cache is used to prevent computing an attribute value more than once per core iteration
        self._attrs_cache: Attributes = {}
        # `_get_attrs_cache` simply caches the `get_attrs()` result
        self._get_attrs_cache: Attributes | None = None

        # Cache attribute definitions
        self._standard_attrdefs_cache: AttributeDefinitions | None = None
        self._additional_attrdefs_cache: AttributeDefinitions | None = None
        self._to_json_attrdefs_cache: AttributeDefinitions | None = None

        self._schema: GenericJSONDict | None = None
        self._value_schema: GenericJSONDict | None = None

        self._last_read_value: tuple[NullablePortValue, int] | None = None
        self._read_value_lock = asyncio.Lock()
        self._value_match_waiters: list[tuple[NullablePortValue, asyncio.Future]] = []

        # Value that's currently being written
        self._writing_value: NullablePortValue = None
        self._last_written_value: tuple[NullablePortValue, int] | None = None
        self._write_value_lock = asyncio.Lock()

        self._write_queue: deque[WriteRequest] = deque(maxlen=self.WRITE_QUEUE_SIZE)
        self._write_task: asyncio.Task | None = None
        try:
            asyncio.get_running_loop()
            self._write_task = asyncio.create_task(self._write_loop())
        except RuntimeError:
            pass

        self._save_lock: asyncio.Lock = asyncio.Lock()
        self._pending_save: bool = False

        self._loaded: bool = False
        self._removed: bool = False
        self._after_set_attr_debounced = Debounced(self._after_set_attr)

    def __str__(self) -> str:
        return f"port {self._id}"

    def __repr__(self) -> str:
        return f"Port({self._id})"

    def initialize(self) -> None:
        pass

    async def get_attrdefs(self) -> AttributeDefinitions:
        if self._standard_attrdefs_cache is None:
            self._standard_attrdefs_cache = await core_attrdefs.resolve(await self.get_standard_attrdefs(), self)

        if self._additional_attrdefs_cache is None:
            self._additional_attrdefs_cache = await core_attrdefs.resolve(await self.get_additional_attrdefs(), self)

        return self._standard_attrdefs_cache | self._additional_attrdefs_cache

    async def get_standard_attrdefs(self) -> AttributeDefinitions:
        return self.STANDARD_ATTRDEFS

    async def get_additional_attrdefs(self) -> AttributeDefinitions:
        return self.ADDITIONAL_ATTRDEFS

    def invalidate_attrdefs(self) -> None:
        self.invalidate_attrs()
        self._standard_attrdefs_cache = None
        self._additional_attrdefs_cache = None
        self._to_json_attrdefs_cache = None
        self._schema = None

    async def get_non_modifiable_attrs(self) -> set[str]:
        attrdefs = await self.get_attrdefs()
        return {n for (n, v) in attrdefs.items() if not v.get("modifiable")}

    async def get_modifiable_attrs(self) -> set[str]:
        attrdefs = await self.get_attrdefs()
        return {n for (n, v) in attrdefs.items() if v.get("modifiable")}

    async def get_attrs(self) -> Attributes:
        """Return the attributes of the port, with the sensitive ones hidden; `get_attr()` gives the actual values."""

        if len(_filter_old_ids(self._old_ids_times)) < len(self._old_ids_times):
            self.invalidate_attr("old_ids")

        if self._get_attrs_cache is not None:
            return self._get_attrs_cache.copy()

        attrs = {}
        attrdefs = await self.get_attrdefs()
        for name in attrdefs:
            v = await self.get_attr(name)
            if v is None:
                continue

            attrs[name] = v

        self._get_attrs_cache = core_attrdefs.hide_sensitive(attrdefs, attrs)

        return self._get_attrs_cache.copy()

    def invalidate_attrs(self) -> None:
        self._attrs_cache = {}
        self._get_attrs_cache = None

    async def get_attr(self, name: str) -> Attribute | None:
        value = self._attrs_cache.get(name)
        if value is not None:
            return value

        method = getattr(self, "attr_get_" + name, None) or getattr(self, "attr_is_" + name, None)
        if method:
            value = method()
            if inspect.isawaitable(value):
                value = await value
            if value is not None:
                self._attrs_cache[name] = value
                return value

        value = getattr(self, "_" + name, None)
        if value is not None:
            self._attrs_cache[name] = value
            return value

        value = await self.attr_get_value(name)
        if value is not None:
            self._attrs_cache[name] = value
            return value

        method = getattr(self, "attr_get_default_" + name, None) or getattr(self, "attr_is_default_" + name, None)
        if method:
            value = method()
            if inspect.isawaitable(value):
                value = await value
            if value is not None:
                self._attrs_cache[name] = value
                return value

        return None  # unsupported attribute

    async def set_attr(self, name: str, value: Attribute) -> None:
        old_value = await self.get_attr(name)
        if old_value is None:
            return

        if old_value == value:
            return

        method = getattr(self, "attr_set_" + name, None)
        if method:
            try:
                result = method(value)
                if inspect.isawaitable(result):
                    await result
            except Exception:
                self.error("failed to set attribute %s", name, exc_info=True)

                raise
        elif hasattr(self, "_" + name):
            setattr(self, "_" + name, value)
        else:
            await self.attr_set_value(name, value)

        # New attributes might have been added or removed after setting an attribute; therefore new definitions might
        # have appeared or disappeared; this will also invalidate attributes cache.
        self.invalidate_attrdefs()

        if self.is_loaded():
            self._after_set_attr_debounced.call(name, value)

    async def _after_set_attr(self, *args) -> None:
        await self.trigger_update()
        for name, value in args:
            await self.handle_attr_change(name, value)

    def invalidate_attr(self, name: str) -> None:
        self._attrs_cache.pop(name, None)
        self._get_attrs_cache = None

    async def handle_attr_change(self, name: str, value: Attribute) -> None:
        method_name = f"handle_{name}"
        method = getattr(self, method_name, None)
        if method:
            try:
                await method(value)
            except Exception as e:
                self.error("%s failed: %s", method_name, e, exc_info=True)

    async def attr_get_value(self, name: str) -> Attribute | None:
        return None

    async def attr_set_value(self, name: str, value: Attribute) -> None:
        return None

    def attr_get_default_display_name(self) -> str:
        return ""

    async def get_pretty_name(self) -> str:
        return await self.get_attr("display_name") or self._id

    async def get_pretty_value(self, value: NullablePortValue = None) -> str:
        choices = await self.get_attr("choices")
        unit = await self.get_attr("unit")
        if value is None:
            value = self.get_last_read_value()

        if value is None:
            return "unknown"  # TODO: i18n

        if choices:
            for choice in choices:
                if choice["value"] == value:
                    return choice["display_name"]

        if self.get_type() == TYPE_BOOLEAN:
            value_str = "on" if value else "off"  # TODO: i18n
        else:
            value_str = str(value)

        if unit:
            return f"{value_str}{unit}"
        else:
            return value_str

    def get_id(self) -> str:
        return self._id

    def attr_get_old_ids(self) -> list[str] | None:
        self._old_ids_times = _filter_old_ids(self._old_ids_times)

        return [id_ for id_, _ in self._old_ids_times] or None

    def copy_with_id(self, id_: str) -> Self:
        """Return a copy with another id, for events about a port that was renamed but isn't loaded anymore."""

        port = copy.copy(self)
        port._id = id_
        port.invalidate_attrs()

        return port

    def get_prefix_owner(self) -> object | None:
        """Return who reserved the prefix of the id for its own ports, such as a slave; local ports have none."""

        return None

    def get_type(self) -> str:
        # This shorthand method is not implemented as an attribute getter to avoid overhead of async calls
        return self._type

    async def is_writable(self) -> bool:
        return await self.get_attr("writable")

    async def is_internal(self) -> bool:
        return await self.get_attr("internal")

    def is_integer(self) -> bool:
        # This shorthand method is not implemented as an attribute getter to avoid overhead of async calls
        return self._integer

    def is_enabled(self) -> bool:
        # This shorthand method is not implemented as an attribute getter to avoid overhead of async calls
        return self._enabled

    async def enable(self) -> None:
        if self._enabled:
            return

        self.debug("enabling")
        self._enabled = True
        # Invalidate all attributes, not just `enabled`: others may be derived from it, e.g. `online`
        self.invalidate_attrs()
        self._update_expired()

        # Reset port expression
        if self._expression:
            sexpression = str(self._expression)
            self.debug('resetting expression "%s"', sexpression)
            self._expression = core_expressions.parse(self.get_id(), sexpression, role=core_expressions.Role.VALUE)

            main.force_eval_expressions(self)

        try:
            await self.handle_enable()
        except Exception:
            self.error("failed to enable")
            self._enabled = False
            self.invalidate_attrs()
            self._update_expired()
            # The port reported itself as enabled until now, so writes may have been queued meanwhile
            self.drop_write_queue()

            raise

    async def disable(self) -> None:
        if not self._enabled:
            return

        # Cancel sequence
        if self._sequence:
            self.debug("canceling current sequence")
            await self._sequence.cancel()
            self._sequence = None

        self.debug("disabling")
        self._enabled = False
        self.invalidate_attrs()
        self._update_expired()

        if self._write_retry_wakeup:
            self._write_retry_wakeup.set()

        try:
            await self.handle_disable()
        except Exception:
            self.error("failed to disable")
            self._enabled = True
            self.invalidate_attrs()
            self._update_expired()

            raise
        finally:
            # A disabled port can't be written to, so drop whatever was queued. Skipped if the port is enabled by
            # now - either rolled back above, or enabled again while `handle_disable()` was suspended. The write
            # loop only holds the queue in the meantime, so it can't drop it behind our back. The `finally` matters
            # for a `CancelledError` out of `handle_disable()`, which leaves the port disabled without rolling back.
            if not self._enabled:
                self.drop_write_queue()

    async def handle_enable(self) -> None:
        pass

    async def handle_disable(self) -> None:
        pass

    async def attr_set_enabled(self, value: bool) -> None:
        if value:
            await self.enable()
        else:
            await self.disable()

    def get_expression(self) -> core_expressions.Expression | None:
        return self._expression

    async def attr_get_expression(self) -> str | None:
        writable = self._attrs_cache.get("writable")  # use cached value if available, to avoid unnecessary await
        if writable is None:
            writable = await self.is_writable()

        if not writable:
            return None

        if self._expression:
            return str(self._expression)
        else:
            return ""

    async def attr_set_expression(self, sexpression: str) -> None:
        writable = self._attrs_cache.get("writable")  # use cached value if available, to avoid unnecessary await
        if writable is None:
            writable = await self.is_writable()

        if not writable:
            self.error("refusing to set expression on non-writable port")
            raise PortError("Cannot set expression on non-writable port")

        if self._sequence:
            self.debug("canceling current sequence")
            await self._sequence.cancel()
            self._sequence = None

        if not sexpression:
            self._expression = None
            expressions_utils.invalidate_deps_map()
            return

        try:
            self.debug('parsing expression "%s"', sexpression)
            expression = core_expressions.parse(self.get_id(), sexpression, role=core_expressions.Role.VALUE)
        except expressions_exceptions.ExpressionParseError as e:
            self.error('failed to set expression "%s": %s', sexpression, e)
            raise InvalidAttributeValue("expression", details=e.to_json()) from e

        self.debug('setting expression "%s"', expression)
        self._expression = expression
        expressions_utils.invalidate_deps_map()

        # This will force expression evaluation for this port right away
        main.force_eval_expressions(self)

    async def attr_get_transform_read(self) -> str:
        if self._transform_read:
            return str(self._transform_read)
        else:
            return ""

    async def attr_set_transform_read(self, stransform_read: str) -> None:
        if not stransform_read:
            self._transform_read = None
            return

        try:
            self.debug('parsing expression "%s"', stransform_read)
            transform_read = core_expressions.parse(
                self.get_id(), stransform_read, role=core_expressions.Role.TRANSFORM_READ
            )

            self.debug('setting read transform "%s"', transform_read)
            self._transform_read = transform_read
        except expressions_exceptions.ExpressionParseError as e:
            self.error('failed to set transform read expression "%s": %s', stransform_read, e)

            raise InvalidAttributeValue("transform_read", details=e.to_json()) from e

    async def attr_get_transform_write(self) -> str | None:
        writable = self._attrs_cache.get("writable")  # use cached value if available, to avoid unnecessary await
        if writable is None:
            writable = await self.is_writable()

        if not writable:
            return None  # only writable ports have transform_write attributes

        if self._transform_write:
            return str(self._transform_write)
        else:
            return ""

    async def attr_set_transform_write(self, stransform_write: str) -> None:
        if not stransform_write:
            self._transform_write = None
            return

        try:
            self.debug('parsing expression "%s"', stransform_write)
            transform_write = core_expressions.parse(
                self.get_id(), stransform_write, role=core_expressions.Role.TRANSFORM_WRITE
            )

            self.debug('setting write transform "%s"', transform_write)
            self._transform_write = transform_write
        except expressions_exceptions.ExpressionParseError as e:
            self.error('failed to set transform write expression "%s": %s', stransform_write, e)

            raise InvalidAttributeValue("transform_write", details=e.to_json()) from e

    async def get_history_interval(self) -> int:
        return await self.get_attr("history_interval")

    async def get_history_retention(self) -> int:
        return await self.get_attr("history_retention")

    def get_history_last_timestamp(self) -> int:
        return self._history_last_timestamp

    def set_history_last_timestamp(self, timestamp: int) -> None:
        self._history_last_timestamp = timestamp

    @abc.abstractmethod
    async def read_value(self) -> NullablePortValue:
        return None

    def get_read_value_time(self) -> int | None:
        """Return when the value from the latest `read_value()` was taken from the port, in milliseconds, for a port
        that offers a value it took earlier. `None` means the value was taken during the read."""

        return None

    def get_last_read_value(self) -> NullablePortValue:
        return self._last_read_value[0] if self._last_read_value else None

    def attr_get_last_read(self) -> int:
        return self._last_read_value[1] // 1000 if self._last_read_value else 0

    def attr_set_expires(self, value: int) -> None:
        self._expires = value
        self._update_expired()

    def is_expired(self) -> bool:
        return self._expired

    def _compute_expired(self) -> bool:
        if not self._expires:
            return False
        if not self._last_read_value:
            return True

        return time.time() * 1000 - self._last_read_value[1] > self._expires * 1000

    def _update_expired(self) -> None:
        """Tell consumers if the value has expired, or stopped being expired, and arm the timer for the next check."""

        if self._expire_timer:
            self._expire_timer.cancel()
            self._expire_timer = None

        if self._removed:  # a read may end after the port is removed
            return

        expired = self._enabled and self._compute_expired()
        if expired != self._expired:
            self._expired = expired
            self.debug("value expired" if expired else "value no longer expired")
            self.invalidate_attr("online")
            if self.is_loaded() and self._enabled:  # a disabled port is offline either way, so nothing changes
                asyncio_utils.fire_and_forget(self.trigger_update())

        if not self._enabled or expired or not self._expires:
            return

        # Not expired, so the port has a read value
        delay = self._last_read_value[1] / 1000 + self._expires - time.time()
        delay = min(max(delay, _EXPIRE_CHECK_MIN_DELAY), _EXPIRE_CHECK_MAX_DELAY)
        self._expire_timer = asyncio.get_running_loop().call_later(delay, self._update_expired)

    @contextlib.contextmanager
    def _tracking_last_value(self) -> Iterator[None]:
        """Flag `$port_id` as changed if the port's last value differs once the wrapped code has run."""

        old_last_value = self.get_last_value()
        yield
        if self.get_last_value() != old_last_value:
            main.add_dep_change(f"${self.get_id()}")

    def set_last_read_value(self, value: NullablePortValue, timestamp_ms: int) -> None:
        """Record a read value. `timestamp_ms` is when the read started."""

        old_read_value = self.get_last_read_value()
        old_last_read = self.attr_get_last_read()
        with self._tracking_last_value():
            self._last_read_value = value, timestamp_ms
        # Reads come in a fast loop, so drop the cached `last_read` only when its value changes
        if self.READ_EXPIRE and self.attr_get_last_read() != old_last_read:
            self.invalidate_attr("last_read")
        # A pending timer means the value hasn't expired, and it re-arms for this read's deadline once it fires. So
        # only the first read and the first read after expiry need a check, done before the value-change event.
        if self._expires and not self._expire_timer:
            self._update_expired()
        if value != old_read_value:
            main.add_dep_change(f"${self.get_id()}?")

        for target_value, future in self._value_match_waiters:
            if not future.done() and value == target_value:
                future.set_result(None)

    async def wait_for_read_value(self, value: NullablePortValue, timeout: float) -> bool:
        """Wait until the port's last read value becomes equal to `value`, but no longer than `timeout` seconds.
        Returns `True` as soon as a matching value is read (right away if it already matches), or `False` if
        `timeout` seconds elapse without a match."""

        if self.get_last_read_value() == value:
            return True

        if timeout <= 0:
            return False

        future = asyncio.get_running_loop().create_future()
        waiter = (value, future)
        self._value_match_waiters.append(waiter)
        try:
            await asyncio.wait_for(future, timeout=timeout)
            return True
        except TimeoutError:
            return False
        finally:
            self._value_match_waiters.remove(waiter)

    async def read_transformed_value(self) -> NullablePortValue:
        value = None
        async with self._read_value_lock:
            value = await self.read_value()

        if self._transform_read:
            eval_context = EvalContext(port_values={self.get_id(): value})
            try:
                value = self.adapt_value_type(await self._transform_read.eval(eval_context))
            except expressions_exceptions.ValueUnavailable:
                value = None

        return value

    def is_reading(self) -> bool:
        return self._read_value_lock.locked()

    async def write_value(self, value: PortValue) -> None:
        pass

    async def _write_value_safe(self, value: PortValue, transformed_value: PortValue) -> None:
        """Write `transformed_value` to the port, one write at a time. The caller makes `value` pending, and it stays
        pending until the write ends; like the last written value, it's the value from before the write transform."""

        async with self._write_value_lock:
            try:
                await self._write_value_with_retries(transformed_value)
                old_written_value = self._last_written_value[0] if self._last_written_value else None
                self._last_written_value = value, int(time.time() * 1000)
                if value != old_written_value:
                    main.add_dep_change(f"${self.get_id()}!")
            finally:
                self._stop_writing()
                self.save_asap()

    def _stop_writing(self) -> None:
        # A written value is the last written value by now, so the last value only changes if the write didn't happen
        with self._tracking_last_value():
            self._writing_value = None

    async def _write_value_with_retries(self, value: PortValue) -> None:
        """Write `value`, retrying a failed write as set by `write_retry_count` and `write_retry_interval`. The settings
        are read again after each failure, so changes apply from the next attempt."""

        attempt = 0
        while True:
            try:
                await self.write_value(value)
                return
            except Exception as e:
                retry_count = self._write_retry_count if self.WRITE_RETRY else 0
                if attempt >= retry_count or not self._enabled:
                    raise

                attempt += 1
                self.warning(
                    "failed to write value %s: %s; retrying in %d ms (%d/%d)",
                    json_utils.dumps(value),
                    e,
                    self._write_retry_interval,
                    attempt,
                    retry_count,
                )
                await self._wait_write_retry(self._write_retry_interval / 1000)

    async def _wait_write_retry(self, interval: float) -> None:
        """Wait `interval` seconds before retrying a write. Raise `PortDisabled` if the port gets disabled first."""

        self._write_retry_wakeup = asyncio.Event()
        try:
            await asyncio.wait_for(self._write_retry_wakeup.wait(), timeout=interval)
        except TimeoutError:
            pass
        finally:
            self._write_retry_wakeup = None

        if not self._enabled:
            raise PortDisabled()

    def get_pending_value(self) -> NullablePortValue:
        """Return the most recent value that's about to be written to the port but hasn't been, yet."""

        try:
            return self._write_queue[-1].value
        except IndexError:
            return self._writing_value

    def get_last_written_value(self) -> NullablePortValue:
        return self._last_written_value[0] if self._last_written_value else None

    def push_write(self, value: PortValue, future: asyncio.Future | None = None) -> None:
        """Push a value to the writing process queue. If `future` is given, it will be resolved with the result of
        (`None`) or exception raised by the eventual `transform_and_write_value()` call for this value. Instead, it
        will fail with a `PortDisabled` if the port gets disabled before the value is written, and with a
        `PortWriteError` if evicted from a full queue or if the port's write loop stops first."""

        if not self._enabled:
            self.debug("refusing to queue value %s: port is disabled", json_utils.dumps(value))
            if future and not future.done():
                future.set_exception(PortDisabled())

            return

        if len(self._write_queue) >= self._write_queue.maxlen:
            evicted = self._write_queue[0]
            if evicted.future and not evicted.future.done():
                evicted.future.set_exception(PortWriteError("evicted from a full write queue"))

        self.debug("pushing value %s to write queue", value)
        with self._tracking_last_value():
            self._write_queue.append(WriteRequest(value, future))

    def drop_write_queue(self) -> None:
        """Drop any queued writes, failing their futures so that no caller is left hanging. They are failed rather
        than cancelled because `CancelledError` is a `BaseException` and would slip through the `except Exception`
        handlers on the API path, leaving the request unanswered."""

        if not self._write_queue:
            return

        self.debug("dropping %d queued write(s)", len(self._write_queue))
        for request in self._write_queue:
            if request.future and not request.future.done():
                request.future.set_exception(PortDisabled())

        with self._tracking_last_value():
            self._write_queue.clear()

    async def push_write_and_wait(self, value: PortValue) -> None:
        """Push a value to the writing process queue and wait for it to actually be written, propagating any
        exception raised in the process."""

        future = asyncio.get_running_loop().create_future()
        self.push_write(value, future=future)
        await future

    async def eval_and_push_write(self, eval_context: EvalContext) -> None:
        """Evaluate the port's expression and push the resulting value to the write queue. Shield any evaluation
        exceptions from caller, but make sure to log them."""

        expression = self.get_expression()

        try:
            value = await expression.eval(eval_context)
        except expressions_exceptions.ExpressionEvalException as e:
            self.debug('evaluation did not complete for expression "%s": %s', expression, e)
            return
        except Exception as e:
            self.error('failed to evaluate expression "%s": %s', expression, e, exc_info=True)
            return

        assert value is not None, "Expression evaluated to None"

        # Results such as complex numbers can't become port values, so they're treated as unavailable
        try:
            adapted_value = self.adapt_value_type(value)
        except (TypeError, ValueError, OverflowError) as e:
            self.debug('expression "%s" evaluated to %s, which is not a valid value: %s', expression, value, e)
            return

        self.debug(
            'expression "%s" evaluated to %s (adapted to %s)',
            expression,
            json_utils.dumps(value),
            json_utils.dumps(adapted_value),
        )

        # Write only a changed result, so that a change made by others stays until the result changes. It's updated
        # before checking the port, so that a result the port already has still counts as the previous one.
        if expression.update_result(adapted_value) and adapted_value != self.get_last_value():
            self.push_write(adapted_value)

    async def _write_loop(self) -> None:
        request: WriteRequest | None = None
        try:
            while True:
                # Hold the queue while the port is disabled: `enable()` and `disable()` each drop what they have
                # to, and dropping here would race with a `disable()` that is still awaiting `handle_disable()`
                if not self._enabled:
                    await asyncio.sleep(settings.core.tick_interval / 1000.0)
                    continue

                try:
                    request = self._write_queue.popleft()
                except IndexError:
                    request = None
                    await asyncio.sleep(settings.core.tick_interval / 1000.0)
                    continue

                try:
                    await self.transform_and_write_value(request.value)
                except Exception as e:
                    # Already logged by `transform_and_write_value()`
                    if request.future and not request.future.done():
                        request.future.set_exception(e)
                    await asyncio.sleep(settings.core.tick_interval / 1000.0)
                else:
                    if request.future and not request.future.done():
                        request.future.set_result(None)
        except asyncio.CancelledError:
            self.debug("eval task cancelled")

            # Don't leave any awaiter hanging: fail the future of the request that was being processed, as well as
            # those of any requests still sitting in the queue. Failed rather than cancelled for the same reason as
            # in `drop_write_queue()`.
            # A fresh exception per future, so that raising one doesn't pollute the traceback of the next
            if request and request.future and not request.future.done():
                request.future.set_exception(PortWriteError("port write loop stopped"))
            for pending_request in self._write_queue:
                if pending_request.future and not pending_request.future.done():
                    pending_request.future.set_exception(PortWriteError("port write loop stopped"))

    async def transform_and_write_value(self, value: PortValue) -> None:
        """Apply write transform (if any) and write the value to the port."""

        value_str = json_utils.dumps(value)
        transformed_value = value

        # Pending from here on, so that the value stays the last value while the write transform runs
        self._writing_value = value

        if self._transform_write:
            eval_context = EvalContext(port_values={self.get_id(): value})
            try:
                transformed_value = self.adapt_value_type(await self._transform_write.eval(eval_context))
            except expressions_exceptions.ValueUnavailable:
                self._stop_writing()
                self.debug("value %s unavailable after write transform", value_str)
                return
            except Exception:
                self._stop_writing()
                self.error("failed to apply write transform to value %s", value_str, exc_info=True)
                self._enforce_value_paused = True
                raise

            value_str = f"{value_str} ({json_utils.dumps(transformed_value)} after write transform)"

        try:
            self.debug("writing value %s", value_str)
            await self._write_value_safe(value, transformed_value)
            self.debug("wrote value %s", value_str)
        except Exception:
            self.error("failed to write value %s", value_str, exc_info=True)
            self._enforce_value_paused = True
            raise

        self._enforce_value_paused = False

    def maybe_enforce_value(self, read_value: NullablePortValue) -> None:
        """Write the last written value again if `read_value`, a changed read, doesn't match it."""

        if not self.ENFORCE_VALUE or not self._enforce_value or self._enforce_value_paused:
            return

        last_written_value = self.get_last_written_value()
        if last_written_value is None or read_value is None or self.get_pending_value() is not None:
            return

        if read_value != last_written_value:
            self.debug(
                "enforcing value %s, read %s",
                json_utils.dumps(last_written_value),
                json_utils.dumps(read_value),
            )
            self.push_write(last_written_value)

    def get_last_value(self) -> NullablePortValue:
        """Returns the most recent value known to the port, preferring pending and last written values over last read
        value.
        """

        # Pending value is always the most recent known value
        pending_value = self.get_pending_value()
        if pending_value is not None:
            return pending_value

        if self._last_written_value:
            if self._last_read_value and self._last_read_value[1] > self._last_written_value[1]:
                return self._last_read_value[0]

            return self._last_written_value[0]

        if self._last_read_value:
            return self._last_read_value[0]

        return None

    def adapt_value_type(self, value: NullablePortValue) -> NullablePortValue:
        if value is None:
            return None

        if self.get_type() == TYPE_BOOLEAN:
            return bool(value)
        else:
            # Drop float arithmetic noise (`21.299999999999997`), keeping the 15 digits that a float always holds
            if isinstance(value, float):
                value = float(f"{value:.15g}")

            # Truncate the value if port accepts only integers
            if self.is_integer():
                return int(value)

            return float(value)

    async def set_sequence(self, values: list[PortValue], delays: list[int], repeat: int) -> None:
        if self._sequence:
            self.debug("canceling current sequence")
            await self._sequence.cancel()
            self._sequence = None

        if values:
            self._sequence = sequence_utils.Sequence(values, delays, repeat, self.push_write, self._on_sequence_finish)

            self.debug("installing sequence")
            self._sequence.start()

    async def _on_sequence_finish(self) -> None:
        self.debug("sequence finished")

        self._sequence = None
        self.save_asap()

    def heart_beat_second(self) -> None:
        pass

    async def to_json(self) -> GenericJSONDict:
        attrs: GenericJSONDict = await self.get_attrs()

        attrs["value"] = self.get_last_read_value() if self._enabled else None

        if self._to_json_attrdefs_cache is None:
            await self.get_attrdefs()  # fills the cache used below
            self._to_json_attrdefs_cache = {
                n: core_attrdefs.to_json(d) for n, d in self._additional_attrdefs_cache.items()
            }

        attrs["definitions"] = self._to_json_attrdefs_cache

        return attrs

    async def load(self) -> None:
        self.debug("loading persisted data")

        data = await persist.get(self.PERSIST_COLLECTION, self.get_id()) or {}
        await self.from_persisted(data)
        self._update_expired()  # the read value is restored after `expires`, so check again

        self._loaded = True
        self.initialize()

    async def reset(self) -> None:
        self.debug("resetting persisted data")
        await self.from_persisted(data={})
        self.invalidate_attrdefs()

    async def from_persisted(self, data: GenericJSONDict) -> None:
        attrs_start = ["enabled"]  # these will be loaded first, in this order
        # These will be loaded last, in this order. Some only exist on writable ports, and a port may only become
        # writable once other attributes are loaded (e.g. its direction).
        attrs_end = ["write_retry_count", "write_retry_interval", "enforce_value", "expression"]

        attr_items = data.items()
        attr_items = [a for a in attr_items if (a[0] not in attrs_start) and (a[0] not in attrs_end)]

        attr_items_start = []
        for n in attrs_start:
            v = data.get(n)
            if v is not None:
                attr_items_start.append((n, v))

        # Sort the rest of the attributes alphabetically
        attr_items.sort(key=lambda i: i[0])

        attr_items_end = []
        for n in attrs_end:
            v = data.get(n)
            if v is not None:
                attr_items_end.append((n, v))

        attr_items = attr_items_start + attr_items + attr_items_end

        for name, value in attr_items:
            if name in (
                "id",
                "old_ids",
                "last_read_value",
                "last_read_timestamp",
                "last_written_value",
                "last_written_timestamp",
            ):
                continue  # value is also among the persisted fields

            # Setting an attribute may add or remove definitions, so look them up again each time
            attrdef = (await self.get_attrdefs()).get(name)
            if not attrdef:
                continue  # don't load attribute w/o definition
            if attrdef.get("_persisted") is False:
                continue  # don't load attributes marked as non-persisted

            shown_value = json_utils.dumps(core_attrdefs.hide_sensitive({name: attrdef}, {name: value})[name])
            try:
                self.debug("loading %s = %s", name, shown_value)
                await self.set_attr(name, value)
            except Exception as e:
                self.error("failed to set attribute %s = %s: %s", name, shown_value, e)

        # state values; a missing timestamp makes the value older than any other, as it can't count as a new one
        if data.get("last_read_value") is not None:
            self._last_read_value = data["last_read_value"], data.get("last_read_timestamp") or 0
            self.debug("loaded last_read_value = %s", json_utils.dumps(data["last_read_value"]))

        if data.get("last_written_value") is not None:
            self._last_written_value = data["last_written_value"], data.get("last_written_timestamp") or 0
            self.debug("loaded last_written_value = %s", json_utils.dumps(data["last_written_value"]))

        self._enforce_value_paused = data.get("enforce_value_paused", False)

        # various
        self._history_last_timestamp = data.get("history_last_timestamp", 0)
        self.load_old_ids(data)

    def load_old_ids(self, data: GenericJSONDict) -> None:
        self._old_ids_times = [(id_, time_) for id_, time_ in data.get("old_ids") or []]
        self.invalidate_attr("old_ids")

    async def save(self) -> None:
        if not self.is_loaded():
            return

        async with self._save_lock:
            if not self._removed:  # by now, the data may be gone or have moved to another id
                await self._save()

    async def _save(self) -> None:
        self.debug("persisting data")

        # Reset it first, so that changes made while saving are saved next time
        self._pending_save = False
        try:
            await persist.replace(self.PERSIST_COLLECTION, self._id, await self.to_persisted())
        except BaseException:
            self._pending_save = True
            raise

    async def to_persisted(self) -> GenericJSONDict:
        d: GenericJSONDict = {
            "id": self.get_id(),
            "history_last_timestamp": self._history_last_timestamp,
            "old_ids": self._old_ids_times,
        }

        d["last_read_value"] = self._last_read_value[0] if self._last_read_value else None
        d["last_read_timestamp"] = self._last_read_value[1] if self._last_read_value else None
        d["last_written_value"] = self._last_written_value[0] if self._last_written_value else None
        d["last_written_timestamp"] = self._last_written_value[1] if self._last_written_value else None
        d["enforce_value_paused"] = self._enforce_value_paused

        # attributes
        for name in await self.get_modifiable_attrs():
            v = await self.get_attr(name)
            if v is None:
                continue

            d[name] = v

        return d

    def save_asap(self) -> None:
        self.debug("marking for saving")
        self._pending_save = True

    def is_pending_save(self) -> bool:
        return self._pending_save

    async def cleanup(self) -> None:
        if self._expire_timer:
            self._expire_timer.cancel()
            self._expire_timer = None

        if self._write_task:
            self._write_task.cancel()
            try:
                await self._write_task
            except asyncio.CancelledError:
                pass
            self._write_task = None

        await self._after_set_attr_debounced.stop()

    def is_loaded(self) -> bool:
        return self._loaded

    def is_removed(self) -> bool:
        return self._removed

    async def remove(self, persisted_data: bool = True, trigger_event: bool = True) -> None:
        """Remove the port; consumers are told it is gone for good only when its persisted data goes too."""

        await self.cleanup()

        self.debug("removing port")
        self._removed = True
        _ports_by_id.pop(self._id, None)
        expressions_utils.invalidate_deps_map()

        async with self._save_lock:  # a running save must end first
            if persisted_data:
                self.debug("removing persisted data")
                await persist.remove(self.PERSIST_COLLECTION, filt={"id": self._id})
            elif self._loaded and self._pending_save:
                try:
                    await self._save()
                except Exception as e:
                    self.error("save failed: %s", e, exc_info=True)

        if persisted_data and core_history.is_enabled():
            await core_history.remove_samples([self], background=True)

        if trigger_event:
            await self.trigger_remove(permanent=persisted_data)

    async def trigger_add(self) -> None:
        await core_events.trigger(core_events.PortAdd(self))

    async def trigger_remove(self, permanent: bool = False) -> None:
        await core_events.trigger(core_events.PortRemove(self, permanent=permanent))

    async def trigger_update(self) -> None:
        await core_events.trigger(core_events.PortUpdate(self))

    async def trigger_value_change(self, old_value: NullablePortValue, new_value: NullablePortValue) -> None:
        await core_events.trigger(core_events.ValueChange(old_value, new_value, self))

    async def get_schema(self) -> GenericJSONDict:
        if self._schema is None:
            self._schema = {"type": "object", "properties": {}, "additionalProperties": False}

            attrdefs = await self.get_attrdefs()
            for name, attrdef in attrdefs.items():
                if not attrdef.get("modifiable"):
                    continue

                if await self.get_attr(name) is None:
                    continue

                self._schema["properties"][name] = core_attrdefs.to_schema(attrdef)

        return self._schema

    async def get_value_schema(self) -> GenericJSONDict:
        if self._value_schema is None:
            # The value follows the port's own attributes, as if they were an attribute definition
            attrdef = {"type": self.get_type(), "integer": self.is_integer()}
            choices = await self.get_attr("choices")
            if choices is not None:
                attrdef["choices"] = choices
            else:
                for field in ("min", "max"):
                    value = await self.get_attr(field)
                    if value is not None:
                        attrdef[field] = value

            self._value_schema = core_attrdefs.to_schema(attrdef)

        return self._value_schema


class Port(BasePort, metaclass=abc.ABCMeta):
    pass


async def load_iter(
    port_args: list[dict[str, Any]],
    trigger_add: bool = True,
    refuse_duplicates: bool = False,
    before_load: Callable[[], Awaitable[None]] | None = None,
) -> AsyncIterator[BasePort]:
    """Load ports from port arguments, yielding each port as it's loaded. With `refuse_duplicates`, no port is loaded
    if any id is taken; `before_load` is called after that check."""

    port_driver_classes = {}
    new_ports: dict[int, BasePort] = {}  # maps position in `port_args` to the new port instance
    errors: dict[int, Exception] = {}

    # Create ports
    for i, ps in enumerate(port_args):
        ps = ps.copy()
        driver = ps.pop("driver", None)
        if not driver:
            errors[i] = PortLoadError("Missing port driver").with_traceback(stack_to_traceback())
            continue

        if isinstance(driver, str):
            if driver not in port_driver_classes:
                try:
                    logger.debug("loading port driver %s", driver)
                    port_driver_classes[driver] = dynload_utils.load_attr(driver)
                except Exception:
                    errors[i] = append_traceback()
                    continue

            port_class = port_driver_classes[driver]
        else:
            port_class = driver

        port_class_desc = f"{port_class.__module__}.{port_class.__name__}"

        try:
            port = port_class(**ps)
        except Exception as e:
            errors[i] = e
            continue

        port_id = port.get_id()
        if not re.match(ID_PATTERN, port_id):
            errors[i] = PortLoadError(f"Invalid port id {port_id}").with_traceback(stack_to_traceback())
            continue

        if port_id in _ports_by_id:
            errors[i] = DuplicatePort(port_id).with_traceback(stack_to_traceback())
            continue

        try:
            port_prefixes.check_port_id(port_id, port.get_prefix_owner())
        except port_prefixes.PrefixInUse as e:
            errors[i] = ReservedPort(port_id, e.prefix, e.owner).with_traceback(stack_to_traceback())
            continue

        _ports_by_id[port.get_id()] = port
        new_ports[i] = port

        logger.debug("initialized %s (driver %s)", port, port_class_desc)

    try:
        if refuse_duplicates and any(isinstance(e, DuplicatePort) for e in errors.values()):
            raise PortLoadErrors(errors)
        if before_load:
            await before_load()
    except Exception:
        for port in new_ports.values():
            _ports_by_id.pop(port.get_id())
        raise

    # Load created ports and yield each one
    yielded = set()
    try:
        for i, port in new_ports.items():
            try:
                await port.load()
            except Exception as e:
                port._removed = True
                _ports_by_id.pop(port.get_id())
                errors[i] = e
                continue

            if trigger_add:
                try:
                    await port.trigger_add()
                except Exception as e:
                    errors[i] = e

            yielded.add(port)
            yield port
    finally:
        # When cancelled, the caller never learns about the remaining ports, so nobody else would remove them
        for port in new_ports.values():
            if port not in yielded and _ports_by_id.get(port.get_id()) is port:
                port._removed = True
                _ports_by_id.pop(port.get_id())

    if errors:
        raise PortLoadErrors(errors)


async def load(port_args: list[dict[str, Any]], trigger_add: bool = True) -> list[BasePort]:
    """Load ports from port arguments. Returns a list of all loaded ports after completion."""
    ports = []
    async for port in load_iter(port_args, trigger_add=trigger_add):
        ports.append(port)

    return ports


async def load_one(cls: str | type, args: dict[str, Any], trigger_add: bool = True) -> BasePort:
    port_args = [dict(driver=cls, **args)]
    try:
        ports = await load(port_args, trigger_add=trigger_add)
    except PortLoadErrors as ple:
        raise ple.errors[0]

    return ports[0]


def get(port_id: str) -> BasePort | None:
    return _ports_by_id.get(port_id)


def get_all() -> ValuesView[BasePort]:
    return _ports_by_id.values()


async def get_unloaded_ids(prefix: str, collection: str = BasePort.PERSIST_COLLECTION) -> list[str]:
    """Return the ids with a given prefix that have saved data but no loaded port, such as those of a disabled
    peripheral. Ids with a longer reserved prefix, such as `a.b.` for `a.`, belong to others and are left out."""

    ids = [d["id"] for d in await persist.query(collection, fields=["id"])]
    ids = [i for i in ids if i.startswith(f"{prefix}.") and i not in _ports_by_id]

    return [i for i in ids if len(port_prefixes.get_prefix(i) or "") <= len(prefix)]


async def rename_ports(new_ids: dict[str, str], collection: str = BasePort.PERSIST_COLLECTION) -> None:
    """Move the saved settings and history of ports to their new ids, then replace the ids wherever they are used."""

    new_ids = {o: n for o, n in new_ids.items() if o != n}
    if not new_ids:
        return

    await move_port_data(new_ids, collection)
    await core_references.replace(Renames(port_ids=new_ids))


async def move_port_data(new_ids: dict[str, str], collection: str = BasePort.PERSIST_COLLECTION) -> None:
    """Move the saved settings and history of ports to their new ids, and add the old ones to their `old_ids`. The ports
    must not be loaded, nor swap their ids. Settings already saved under a new id are replaced, while histories are
    joined."""

    if not new_ids:
        return

    for old_id, new_id in new_ids.items():
        if new_id in _ports_by_id:
            raise DuplicatePort(new_id)
        if old_id in _ports_by_id:
            raise PortError(f"Port {old_id} is still loaded")
    if len(set(new_ids.values())) < len(new_ids):
        raise PortError("Several ports would get the same id")

    logger.debug("renaming ports: %s", ", ".join(f"{o} to {n}" for o, n in new_ids.items()))

    # Read everything first, since the new id of a port may be the old one of another
    records = {n: await persist.get(collection, o) or {} for o, n in new_ids.items()}
    now = int(time.time())
    for old_id, new_id in new_ids.items():
        # Ports that aren't saved yet have old ids, too
        # After a rename back, the port has its first id again, and the other one may already be there
        old_ids = [(i, t) for i, t in records[new_id].get("old_ids") or [] if i not in (old_id, new_id)]
        old_ids = _filter_old_ids([*old_ids, (old_id, now)])
        await persist.replace(collection, new_id, records[new_id] | {"old_ids": old_ids})

    if core_history.is_enabled():
        await core_history.rename_samples(new_ids)

    # The old data goes last, so that nothing is lost if something above fails
    for old_id in new_ids:
        if old_id not in records:
            await persist.remove(collection, filt={"id": old_id})


async def replace_in_expressions(renames: Renames, collection: str = BasePort.PERSIST_COLLECTION) -> None:
    """Replace old names in the expressions of the ports that are saved in `collection`, loaded or not."""

    done = await _replace_in_loaded_expressions(renames, collection, skip=set())

    for record in await persist.query(collection, fields=["id", "expression"]):
        id_, sexpression = record["id"], record.get("expression")
        port = _ports_by_id.get(id_)
        if not sexpression or (port and port.is_loaded()):
            continue

        try:
            new_sexpression = core_expressions.replace_references(sexpression, renames, core_expressions.Role.VALUE)
        except expressions_exceptions.ExpressionParseError as e:
            logger.warning('failed to replace references in the expression of %s, "%s": %s', id_, sexpression, e)
            continue

        if new_sexpression != sexpression:
            await persist.update(collection, {"expression": new_sexpression}, {"id": id_})

    # Ports that were loading meanwhile may have read their old expressions
    await _replace_in_loaded_expressions(renames, collection, skip=done)


async def _replace_in_loaded_expressions(renames: Renames, collection: str, skip: set[BasePort]) -> set[BasePort]:
    """Return the ports whose expressions were looked at."""

    ports = [
        p for p in _ports_by_id.values() if p.PERSIST_COLLECTION == collection and p.get_expression() and p not in skip
    ]
    changed = [p for p in ports if p.get_expression().replace_references(renames)]
    if changed:
        expressions_utils.invalidate_deps_map()

    for port in changed:
        port.debug('expression is now "%s"', port.get_expression())
        port.invalidate_attr("expression")
        port.save_asap()
        if port.is_loaded():
            await port.trigger_update()

    return set(ports)


core_references.add_handler(replace_in_expressions)


async def save_loop() -> None:
    while True:
        try:
            for port in list(get_all()):
                if not port.is_pending_save():
                    continue

                try:
                    await port.save()
                except Exception as e:
                    port.error("save failed: %s", e, exc_info=True)

            await asyncio.sleep(settings.core.persist_interval / 1000.0)

        except asyncio.CancelledError:
            logger.debug("save task cancelled")
            break


async def init() -> None:
    global _save_loop_task

    _save_loop_task = asyncio.create_task(save_loop())


async def cleanup() -> None:
    if _save_loop_task:
        _save_loop_task.cancel()
        try:
            await _save_loop_task
        except asyncio.CancelledError:
            pass

    tasks = [asyncio.create_task(port.remove(persisted_data=False)) for port in _ports_by_id.values()]
    if tasks:
        await asyncio.wait(tasks)


async def reset() -> None:
    logger.debug("clearing ports persisted data")
    await persist.remove(BasePort.PERSIST_COLLECTION)


from qtoggleserver.core import main
from qtoggleserver.utils import expressions as expressions_utils
