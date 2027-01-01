import asyncio
import copy
import math
import re
import time

from collections import deque
from typing import TYPE_CHECKING

from qtoggleserver.conf import settings
from qtoggleserver.core import ports as core_ports
from qtoggleserver.core import responses as core_responses
from qtoggleserver.core.typing import (
    Attribute,
    AttributeDefinitions,
    Attributes,
    GenericJSONDict,
    NullablePortValue,
    PortValue,
)

from . import exceptions


if TYPE_CHECKING:
    from .devices import Slave


_DEVICE_EXPRESSION_RE = re.compile(r"^(device_)+expression$")
_DEVICE_HISTORY_RE = re.compile(r"^(device_)+history_[a-z0-9_]+$")

MASTER_ATTRS = {
    "id",  # always use the special slave.id notation
    "old_ids",  # in the slave.id notation, also with the previous names of the slave
    "tag",  # always kept on master, ignored on slave
    "expression",  # kept and managed on master, separate attribute for slave
    "history_interval",  # kept and managed on master, separate attribute for slave
    "history_retention",  # kept and managed on master, separate attribute for slave
    "online",  # use slave value unless slave itself offline or port disabled
}

# Attributes that only the slave can tell, so the master must not fill them in with its own values
REMOTE_ONLY_ATTRS = {
    "last_read",
    "expires",
}


# Attributes that the slave applies when it reports them, and the master applies otherwise. Each one maps to the
# attribute whose presence on the slave decides it.
SLAVE_OR_MASTER_ATTRS = {
    "write_retry_count": "write_retry_count",
    "write_retry_interval": "write_retry_count",
    "enforce_value": "enforce_value",
}


class SlavePort(core_ports.BasePort):
    PERSIST_COLLECTION = "slave_ports"

    # The slave reports when its values were read and when they expire
    READ_EXPIRE = True

    # The definitions of the slave's own copies of these attributes, named `device_<name>`, `device_device_<name>`, ...
    _DOUBLED_ATTRDEFS = {
        "expression": {
            "display_name": "Expression",
            "description": "An expression that controls the port value directly on the device.",
            "type": "string",
            "modifiable": True,
            "group": "Expressions",
            "order": 430,
        },
        "history_interval": {
            "display_name": "History Sampling Interval",
            "description": "Determines how often the port value will be sampled and saved to history, directly on the "
            "device.",
            "type": "number",
            "integer": True,
            "modifiable": True,
            "min": -1,
            "max": 2147483647,
            "group": "History",
            "order": 620,
        },
        "history_retention": {
            "display_name": "History Retention",
            "description": "Determines for how long historical data will be kept for this port, directly on the "
            "device.",
            "type": "number",
            "integer": True,
            "modifiable": True,
            "min": 0,
            "max": 2147483647,
            "group": "History",
            "order": 630,
        },
    }

    _PROVISIONING_ATTRDEF = {"type": "list", "items": {"type": "string"}, "unique": True, "modifiable": False}

    # COMPAT: for slaves on qToggle API < 1.3
    _PERSISTED_ATTRDEF = {
        "display_name": "Persist Value",
        "description": "Controls whether the port value is preserved when the device restarts.",
        "type": "boolean",
        "modifiable": True,
        "group": "General",
        "order": 220,
    }

    def __init__(self, slave: Slave, attrs: Attributes) -> None:
        self._slave: Slave = slave

        self._remote_id: str = attrs["id"]

        # Value
        self._cached_value: NullablePortValue = None
        self._cached_value_time_ms: int | None = None
        self._remote_value_queue: deque[tuple[NullablePortValue, int]] = deque()

        # Attributes cache
        self._cached_attrs: Attributes = {}

        # Names of attributes that will be updated remotely asap
        self._remote_update_pending_attrs: set[tuple[str, Attribute]] = set()

        # Tag is kept locally
        self._tag: str = ""

        # Names of attributes (including value) that have been changed while device was offline and have to be
        # provisioned later
        self._provisioning: set[str] = set()

        # Sends the master's own settings to a slave that has started to apply them itself
        self._hand_over_task: asyncio.Task | None = None

        port_id = f"{slave.get_name()}.{self._remote_id}"

        super().__init__(port_id)

        # The port is new, so no write to it can be older than now
        self.update_cached_attrs(attrs, int(time.time() * 1000))

    @property
    def WRITE_RETRY(self) -> bool:
        # Only one of master and slave may retry, or a write would be retried by both
        return not self.attr_on_slave("write_retry_count")

    @property
    def ENFORCE_VALUE(self) -> bool:
        return not self.attr_on_slave("enforce_value")

    def attr_on_slave(self, name: str) -> bool:
        """Tell whether the slave applies attribute `name` of `SLAVE_OR_MASTER_ATTRS`, rather than the master."""

        return SLAVE_OR_MASTER_ATTRS[name] in self._cached_attrs

    async def get_standard_attrdefs(self) -> AttributeDefinitions:
        attrdefs = copy.copy(core_ports.STANDARD_ATTRDEFS)

        # Hide attributes that the slave doesn't report, so that the master refuses to set them
        for name in REMOTE_ONLY_ATTRS:
            if name not in self._cached_attrs:
                attrdefs.pop(name, None)

        # The slave's own settings show whenever it reports them; the master's follow the usual rules
        for name in SLAVE_OR_MASTER_ATTRS:
            if self.attr_on_slave(name):
                if name in self._cached_attrs:
                    attrdefs[name] = attrdefs[name] | {"_enabled": True}
                else:
                    attrdefs.pop(name)

        attrdefs["provisioning"] = self._PROVISIONING_ATTRDEF.copy()

        return attrdefs

    async def get_additional_attrdefs(self) -> AttributeDefinitions:
        attrdefs = copy.copy(self._cached_attrs.get("definitions", {}))

        # COMPAT: slaves on qToggle API < 1.3 have `persisted` as a standard attribute and send no definition for it
        if "persisted" in self._cached_attrs and "persisted" not in attrdefs:
            attrdefs["persisted"] = self._PERSISTED_ATTRDEF.copy()

        # The slave's own copies go after the master's attribute; they replace any definitions the slave sends for them
        for name, attrdef in self._DOUBLED_ATTRDEFS.items():
            for i in range(1, 10):
                if (i - 1) * "device_" + name not in self._cached_attrs:
                    break

                nth = f"({i})" if i > 1 else ""
                attrdefs[i * "device_" + name] = attrdef | {
                    "display_name": f"Device{nth} {attrdef['display_name']}",
                    "order": attrdef["order"] + i - 1,
                }

        return attrdefs

    def get_prefix_owner(self) -> Slave:
        return self._slave

    def get_remote_id(self) -> str:
        return self._remote_id

    async def get_attr(self, name: str) -> Attribute | None:
        # device_expression        - mapped to expression on slave
        # device_history_interval  - mapped to history_interval on slave
        # device_history_retention - mapped to history_retention on slave

        if name in MASTER_ATTRS or (name in SLAVE_OR_MASTER_ATTRS and not self.attr_on_slave(name)):
            return await super().get_attr(name)
        elif _DEVICE_EXPRESSION_RE.match(name) or _DEVICE_HISTORY_RE.match(name):  # strip leading "device_"
            return self.get_cached_attr(name[7:])

        value = self._cached_attrs.get(name)
        if value is not None or name in REMOTE_ONLY_ATTRS:
            return value

        return await super().get_attr(name)

    async def set_attr(self, name: str, value: Attribute) -> None:
        if name in MASTER_ATTRS or (name in SLAVE_OR_MASTER_ATTRS and not self.attr_on_slave(name)):
            # Attributes that always stay locally, on master
            await super().set_attr(name, value)
        else:
            if _DEVICE_EXPRESSION_RE.match(name) or _DEVICE_HISTORY_RE.match(name):  # strip leading "device_"
                name = name[7:]

            if self._slave.is_online():
                self._remote_update_pending_attrs.add((name, value))

                # Skip an IO loop iteration, allowing setting multiple attributes in one request
                await asyncio.sleep(0)

                try:
                    await self._update_attrs_remotely()
                except Exception as e:
                    # Map exceptions to specific slave API errors
                    raise exceptions.adapt_api_error(e) from e
            else:  # offline
                # Allow provisioning for offline devices
                self.debug("marking attribute %s for provisioning", name)
                self._provisioning.add(name)
                self._cached_attrs[name] = value
                self.invalidate_attr(name)
                if name == "expires":
                    self.update_expires()

                await self.trigger_update()

    def get_cached_attr(self, name: str) -> Attribute | None:
        return self._cached_attrs.get(name)

    def get_cached_attrs(self) -> Attributes:
        return self._cached_attrs.copy()

    def update_cached_attrs(self, attrs: Attributes, timestamp_ms: int) -> None:
        """Replace the cached attributes. If `attrs` has a value, the slave took it at `timestamp_ms` or later."""

        self._cached_attrs = attrs.copy()

        # A port loaded from persisted data may have been created without its real type
        self._type = attrs.get("type", self._type)
        self._integer = attrs.get("integer", self._integer)
        self._value_schema = None

        # Value can be found among attrs, but we don't want it as attribute
        if "value" in attrs:
            self.push_remote_value(self._cached_attrs.pop("value"), timestamp_ms)

        self.invalidate_attrdefs()
        self.update_expires()
        self._hand_over_to_slave()

    def _hand_over_to_slave(self) -> None:
        """Send the master's own settings to the slave, for attributes the slave has started to apply itself (e.g.
        after an update). Only settings that differ from the defaults are sent; the master's go back to the defaults."""

        attrs: Attributes = {}
        if self.attr_on_slave("write_retry_count") and self._write_retry_count:
            attrs["write_retry_count"] = self._write_retry_count
            attrs["write_retry_interval"] = self._write_retry_interval
            self._write_retry_count = 0
            self._write_retry_interval = core_ports.DEFAULT_WRITE_RETRY_INTERVAL
        if self.attr_on_slave("enforce_value") and self._enforce_value:
            attrs["enforce_value"] = True
            self._enforce_value = False

        if attrs:
            self.debug("handing over %s to slave", ", ".join(attrs))
            self._hand_over_task = asyncio.create_task(self._set_attrs_on_slave(attrs))

    async def _set_attrs_on_slave(self, attrs: Attributes) -> None:
        try:
            for name, value in attrs.items():
                await self.set_attr(name, value)
        except Exception as e:
            # Provision them instead, so that the master's settings aren't lost
            self.error("failed to hand over attributes to slave: %s", e)
            self._cached_attrs.update(attrs)
            self._provisioning.update(attrs)

        self.save_asap()

    def update_expires(self) -> None:
        """Apply the slave's `expires` on the master, but only for a permanently offline slave, which can't apply it."""

        expires = (self._cached_attrs.get("expires") or 0) if self._slave.is_permanently_offline() else 0
        if expires != self._expires:
            self._expires = expires
            self._update_expired()

    async def update_enabled(self) -> None:
        if self._cached_attrs.get("enabled") and not self.is_enabled():
            await self.enable()
        elif not self._cached_attrs.get("enabled") and self.is_enabled():
            await self.disable()

    async def _update_attrs_remotely(self) -> None:
        if not self._remote_update_pending_attrs:
            return

        body = {}
        for name, value in self._remote_update_pending_attrs:
            # Transform expressions reference themselves locally via the slave.id identifier; we need to remove the
            # slave name prefix before sending it to the slave
            if name in ("transform_read", "transform_write"):
                value = value.replace(self._id, self._remote_id)

            body[name] = value

        self._remote_update_pending_attrs = set()

        try:
            await self._slave.api_call("PATCH", f"/ports/{self._remote_id}", body, timeout=settings.slaves.long_timeout)
            self.debug("successfully updated attributes remotely")
        except Exception as e:
            self.debug("failed to update attributes remotely: %s", e)

            raise

    async def attr_is_online(self) -> bool:
        if not self._enabled or self.is_expired():
            return False

        # A permanently offline slave is never online, so its ports follow what it last reported
        if not self._slave.is_online() and not self._slave.is_permanently_offline():
            return False

        # A device may send the attribute with a null value; treat that as online, just like a missing attribute
        online = self._cached_attrs.get("online")
        return True if online is None else online

    async def attr_get_provisioning(self) -> list[str]:
        return list(self._provisioning)

    def get_provisioning_attrs(self) -> Attributes:
        provisioning = {}
        for name in self._provisioning:
            value = self._cached_attrs.get(name)
            if value is not None:
                provisioning[name] = value

        return provisioning

    def get_provisioning_value(self) -> PortValue | None:
        if "value" in self._provisioning:
            return self._cached_value

        return None

    def clear_provisioning(self) -> None:
        self._provisioning = set()

    def push_remote_value(self, value: NullablePortValue, timestamp_ms: int) -> None:
        """Queue a value received from the slave, which took it at `timestamp_ms` or later."""

        self._remote_value_queue.appendleft((value, timestamp_ms))

    def get_last_remote_value(self) -> NullablePortValue:
        try:
            return self._remote_value_queue[0][0]
        except IndexError:
            return self._cached_value

    def get_last_remote_value_time(self) -> int | None:
        try:
            return self._remote_value_queue[0][1]
        except IndexError:
            return self._cached_value_time_ms

    async def read_value(self) -> NullablePortValue:
        try:
            self._cached_value, self._cached_value_time_ms = self._remote_value_queue.pop()
            return self._cached_value
        except IndexError:
            raise core_ports.SkipRead()

    def get_read_value_time(self) -> int | None:
        # Values wait in the queue, and may predate a write that has completed since they were received
        return self._cached_value_time_ms

    def get_write_timeout(self) -> int:
        """How long to wait for the slave to write a value, in seconds. A slave that retries its writes answers only
        after its last retry."""

        timeout = settings.slaves.long_timeout
        if self.attr_on_slave("write_retry_count"):
            retry_count = self._cached_attrs.get("write_retry_count") or 0
            retry_interval = self._cached_attrs.get("write_retry_interval") or 0
            timeout += math.ceil(retry_count * retry_interval / 1000)

        return timeout

    async def write_value(self, value: PortValue) -> None:
        if self._slave.is_online():
            try:
                await self._slave.api_call(
                    "PATCH", f"/ports/{self._remote_id}/value", value, timeout=self.get_write_timeout()
                )
            except core_responses.HTTPError as e:
                # COMPAT: older implementations use 502 and 504 for these errors, instead of 500
                if e.code == "port-error" and e.status in (500, 502):
                    message = e.params.get("message")
                    if message:
                        raise core_ports.PortError(message)
                    else:
                        raise core_ports.PortError()

                if e.code == "port-timeout" and e.status in (500, 504):
                    raise core_ports.PortTimeout()

                raise exceptions.adapt_api_error(e) from e
        else:  # offline
            # Allow provisioning for offline devices
            self.debug("marking value for provisioning")
            self._cached_value = value
            self._provisioning.add("value")
            await self.save()  # save provisioning value

            # We need to trigger a port-update because our provisioning attribute has changed
            await self.trigger_update()

    async def set_sequence(self, values: list[PortValue], delays: list[int], repeat: int) -> None:
        if not self._slave.is_online():
            raise exceptions.DeviceOffline(self._slave)

        try:
            await self._slave.api_call(
                "PATCH", f"/ports/{self._remote_id}/sequence", {"values": values, "delays": delays, "repeat": repeat}
            )
            self.debug("sequence sent remotely")
        except Exception as e:
            self.error("failed to send sequence remotely: %s", e)

            # Map exceptions to specific slave API errors
            raise exceptions.adapt_api_error(e) from e

    async def from_persisted(self, data: GenericJSONDict) -> None:
        # Only consider locally persisted attributes for permanently offline devices. For online devices, we always use
        # fresh attributes received from device.
        attrs = data.get("attrs")
        if attrs and self._slave.is_permanently_offline():
            if "value" in data:
                attrs["value"] = data["value"]

            # Keep the time the value was taken, so that a restart doesn't make it look new
            value_timestamp = data.get("value_timestamp") or 0
            self.update_cached_attrs(attrs, value_timestamp)

            # A restored value counts as read, so that `expires` applies to it right away
            if data.get("value") is not None:
                self._last_read_value = data["value"], value_timestamp

        # Attributes that are kept on master
        for attr in MASTER_ATTRS - {"id", "old_ids"}:
            if attr in data:
                await self.set_attr(attr, data[attr])

        self._history_last_timestamp = data.get("history_last_timestamp", 0)
        self.load_old_ids(data)
        self._provisioning = set(data.get("provisioning", []))

        # The master's own write retry and enforce settings, for slaves that don't apply them
        self._write_retry_count = data.get("write_retry_count", 0)
        self._write_retry_interval = data.get("write_retry_interval", core_ports.DEFAULT_WRITE_RETRY_INTERVAL)
        self._enforce_value = data.get("enforce_value", False)
        self._enforce_value_paused = data.get("enforce_value_paused", False)
        self._hand_over_to_slave()

        # Enable if enabled remotely
        await self.update_enabled()

    async def to_persisted(self) -> GenericJSONDict:
        return {
            "id": self.get_id(),
            "old_ids": self._old_ids_times,
            "tag": self._tag,
            "expression": str(self._expression or ""),
            "history_interval": self._history_interval,
            "history_retention": self._history_retention,
            "history_last_timestamp": self._history_last_timestamp,
            "provisioning": list(self._provisioning),
            "write_retry_count": self._write_retry_count,
            "write_retry_interval": self._write_retry_interval,
            "enforce_value": self._enforce_value,
            "enforce_value_paused": self._enforce_value_paused,
            "attrs": self._cached_attrs,
            "value": self._cached_value,
            "value_timestamp": self._cached_value_time_ms,
        }

    def take_over(self, port: SlavePort) -> None:
        """Continue with the values of the instance that this one replaces, until newer ones come."""

        if self._cached_value_time_ms is None:
            self._cached_value, self._cached_value_time_ms = port._cached_value, port._cached_value_time_ms
        self._last_read_value = self._last_read_value or port._last_read_value
        self._last_written_value = self._last_written_value or port._last_written_value

    async def handle_enable(self) -> None:
        # Fetch current port value, but not before slaves are ready. Slaves aren't ready during initial loading at
        # startup, at which point we've got recent values for all slave ports
        if self._slave.is_ready():
            self.debug("fetching port value")

            started_ms = int(time.time() * 1000)
            try:
                value = await self._slave.api_call("GET", f"/ports/{self._remote_id}/value", retry_counter=None)
            except Exception as e:
                self.error("failed to fetch port value: %s", e)
            else:
                if value is not None:
                    self.push_remote_value(value, started_ms)
