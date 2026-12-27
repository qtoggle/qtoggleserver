import abc
import asyncio
import hashlib
import inspect
import logging
import re
import socket
import sys
import time

from collections.abc import Callable
from datetime import UTC, datetime
from typing import Any

from qtoggleserver import system, version
from qtoggleserver.conf import settings
from qtoggleserver.core import attrdefs as core_attrdefs
from qtoggleserver.core.typing import Attribute, AttributeDefinition, AttributeDefinitions, Attributes, GenericJSONDict
from qtoggleserver.system import fwupdate
from qtoggleserver.utils import cache as cache_utils
from qtoggleserver.utils import dynload as dynload_utils
from qtoggleserver.utils import json as json_utils
from qtoggleserver.utils.cmd import run_get_cmd, run_set_cmd

from . import events as device_events
from .exceptions import DeviceAttributeError, NoSuchDriver


logger = logging.getLogger(__name__)


EMPTY_PASSWORD_HASH = hashlib.sha256(b"").hexdigest()
ATTRS_UPDATE_INTERVAL = 5


name: str = re.sub(r"[^a-zA-Z0-9_-]", "", socket.gethostname())
if not re.match("^[a-zA-Z_]", name):  # make sure name starts with a letter or underscore
    name = f"q{name}"
name = name[:32]

display_name: str = ""
admin_password_hash: str | None = None
normal_password_hash: str | None = None
viewonly_password_hash: str | None = None

_schema: GenericJSONDict | None = None
_attrdefs_cache: AttributeDefinitions | None = None
_to_json_attrdefs_cache: AttributeDefinitions | None = None
_attrs_update_task: asyncio.Task | None = None
_attrs_cache: Attributes | None = None
_disclosed_attrs_cache: Attributes | None = None
_attrs_cache_token: object = object()  # replaced at each invalidation, so that older values aren't cached
_attrs_lock: asyncio.Lock = asyncio.Lock()


class AttrDefDriver(metaclass=abc.ABCMeta):
    DISPLAY_NAME: str | None = None
    DESCRIPTION: str | None = None
    TYPE: str = "boolean"
    MODIFIABLE: bool = False
    UNIT: str | None = None
    MIN: float | None = None
    MAX: float | None = None
    INTEGER: bool = False
    STEP: float | None = None
    CHOICES: list[dict] | None = None
    PATTERN: str | None = None
    SENSITIVE: bool = False
    RECONNECT: bool = False
    GROUP: str | None = None
    ORDER: float | None = None

    PERSISTED: bool = False
    CACHE_LIFETIME: int = 0

    def __init__(self) -> None:
        self._cached_value: Attribute | None = None
        self._cached_timestamp: float = 0
        # A value read before a change must not be cached after it
        self._value_lock: asyncio.Lock = asyncio.Lock()

    def get_display_name(self) -> str | None:
        return self.DISPLAY_NAME

    def get_description(self) -> str | None:
        return self.DESCRIPTION

    def get_type(self) -> str:
        return self.TYPE

    def is_modifiable(self) -> bool:
        return self.MODIFIABLE

    def get_unit(self) -> str | None:
        return self.UNIT

    def get_min(self) -> float | None:
        return self.MIN

    def get_max(self) -> float | None:
        return self.MAX

    def is_integer(self) -> bool:
        return self.INTEGER

    def get_step(self) -> float | None:
        return self.STEP

    def get_choices(self) -> list[dict] | None:
        return self.CHOICES

    def get_pattern(self) -> str | None:
        return self.PATTERN

    def is_sensitive(self) -> bool:
        return self.SENSITIVE

    def needs_reconnect(self) -> bool:
        return self.RECONNECT

    def get_group(self) -> str | None:
        return self.GROUP

    def get_order(self) -> float | None:
        return self.ORDER

    def is_enabled(self) -> bool:
        return True

    def is_persisted(self) -> bool:
        return self.PERSISTED

    def get_cache_lifetime(self) -> int:
        return self.CACHE_LIFETIME

    @abc.abstractmethod
    async def get_value(self) -> Attribute:
        pass

    async def set_value(self, value: Attribute) -> None:
        # Not an abstract method as we don't implement this method for non-modifiable attributes
        pass

    async def _getter(self) -> Attribute:
        async with self._value_lock:
            cache_lifetime = self.get_cache_lifetime()
            if (
                cache_lifetime > 0
                and self._cached_value is not None
                and time.time() - self._cached_timestamp < cache_lifetime
            ):
                return self._cached_value

            self._cached_value = await self.get_value()
            self._cached_timestamp = time.time()

            return self._cached_value

    async def _setter(self, value: Attribute) -> None:
        async with self._value_lock:
            self._cached_timestamp = 0
            await self.set_value(value)

    def to_attrdef(self) -> AttributeDefinition:
        attrdef = {
            "_enabled": self.is_enabled,  # intentionally supplied as callable
            "display_name": self.get_display_name(),
            "description": self.get_description(),
            "type": self.get_type(),
            "modifiable": self.is_modifiable(),
            "unit": self.get_unit(),
            "min": self.get_min(),
            "max": self.get_max(),
            "integer": self.is_integer() or None,
            "step": self.get_step(),
            "choices": self.get_choices(),
            "pattern": self.get_pattern(),
            "sensitive": self.is_sensitive() or None,
            "reconnect": self.needs_reconnect() or None,
            "group": self.get_group(),
            "order": self.get_order(),
            "_persisted": self.is_persisted() or None,
            "_getter": self._getter,
            "_setter": self._setter,
        }

        # Keep only non-null fields
        return {k: v for k, v in attrdef.items() if v is not None}


def attr_get_name() -> str:
    global name
    if settings.core.device_name.get_cmd:
        result = run_get_cmd(settings.core.device_name.get_cmd, cmd_name="device name", required_fields=["name"])
        name = result["name"]

    return name


def attr_set_name(value: str) -> None:
    global name
    name = value

    if settings.core.device_name.set_cmd:
        run_set_cmd(settings.core.device_name.set_cmd, cmd_name="device name", name=value)


def attr_get_display_name() -> str:
    return display_name


def attr_set_display_name(value: str) -> None:
    global display_name
    display_name = value


@cache_utils.ttl_cached(ttl=60)
def attr_get_api_version() -> str:
    from qtoggleserver.core import api as core_api

    return core_api.API_VERSION


@cache_utils.ttl_cached(ttl=60)
async def attr_get_version() -> str:
    if settings.system.fwupdate.driver:
        return await fwupdate.get_current_version()
    else:
        return version.VERSION


@cache_utils.ttl_cached(ttl=60)
async def attr_is_auto_update_enabled() -> bool:
    if settings.system.fwupdate.driver:
        return await fwupdate.is_auto_update_enabled()
    else:
        return False


async def attr_set_auto_update_enabled(value: bool) -> None:
    if settings.system.fwupdate.driver:
        await fwupdate.set_auto_update_enabled(value)
        attr_is_auto_update_enabled.cache_clear()


def attr_get_flags() -> list[str]:
    from qtoggleserver.core import history as core_history

    flags = ["expressions"]
    if settings.system.fwupdate.driver:
        flags.append("firmware")

    if settings.core.backup_support:
        flags.append("backup")

    if core_history.is_enabled():
        flags.append("history")

    if settings.core.listen_support:
        flags.append("listen")

    if settings.slaves.enabled:
        flags.append("master")

    if settings.reverse.enabled:
        flags.append("reverse")

    if settings.core.sequences_support:
        flags.append("sequences")

    if settings.core.tls_support:
        flags.append("tls")

    if settings.webhooks.enabled:
        flags.append("webhooks")

    return flags


def attr_get_password(which: str) -> str:
    core_device_attrs = sys.modules[__name__]
    password_hash = getattr(core_device_attrs, f"{which}_password_hash")
    return ["set", ""][password_hash == EMPTY_PASSWORD_HASH]


def attr_set_password(which: str, value: str) -> None:
    # Call password set command, if available
    if settings.core.passwords.set_cmd:
        run_set_cmd(
            settings.core.passwords.set_cmd, cmd_name="password", log_values=False, username=which, password=value
        )

    core_device_attrs = sys.modules[__name__]
    password_hash = hashlib.sha256(value.encode()).hexdigest()
    setattr(core_device_attrs, f"{which}_password_hash", password_hash)


def _set_log_level(value: str) -> None:
    logging.getLogger().setLevel(value)
    settings.logging["root"]["level"] = value


ATTRDEFS = {
    "name": {
        "type": "string",
        "modifiable": True,
        "min": 1,
        "max": 32,
        "pattern": r"^[_a-zA-Z][_a-zA-Z0-9-]{0,31}$",
        "exclude": core_attrdefs.RESERVED_NAMES,
        "_standard": True,
        "_persisted": True,
        "_getter": attr_get_name,
        "_setter": attr_set_name,
    },
    "display_name": {
        "type": "string",
        "modifiable": True,
        "max": 64,
        "_standard": True,
        "_persisted": True,
        "_getter": attr_get_display_name,
        "_setter": attr_set_display_name,
    },
    "version": {
        "type": "string",
        "_standard": True,
        "_getter": attr_get_version,
    },
    "firmware_auto_update": {
        "type": "boolean",
        "modifiable": True,
        "_standard": True,
        "_enabled": lambda: bool(settings.system.fwupdate.driver),
        "_getter": attr_is_auto_update_enabled,
        "_setter": attr_set_auto_update_enabled,
    },
    "api_version": {
        "type": "string",
        "_standard": True,
        "_getter": attr_get_api_version,
    },
    "vendor": {
        "type": "string",
        "_standard": True,
        "_getter": lambda: version.VENDOR,
    },
    "admin_password": {
        "type": "string",
        "modifiable": True,
        "max": 32,
        "sensitive": True,
        "_standard": True,
        "_getter": lambda: attr_get_password("admin"),
        "_setter": lambda v: attr_set_password("admin", v),
    },
    "normal_password": {
        "type": "string",
        "modifiable": True,
        "max": 32,
        "sensitive": True,
        "_standard": True,
        "_getter": lambda: attr_get_password("normal"),
        "_setter": lambda v: attr_set_password("normal", v),
    },
    "viewonly_password": {
        "type": "string",
        "modifiable": True,
        "max": 32,
        "sensitive": True,
        "_standard": True,
        "_getter": lambda: attr_get_password("viewonly"),
        "_setter": lambda v: attr_set_password("viewonly", v),
    },
    "flags": {
        "type": "list",
        "items": {"type": "string"},
        "unique": True,
        "_standard": True,
        "_getter": attr_get_flags,
    },
    "virtual_ports": {
        "type": "number",
        "integer": True,
        "_standard": True,
        "_enabled": lambda: bool(settings.core.virtual_ports),
        "_getter": lambda: settings.core.virtual_ports,
    },
    "uptime": {
        "type": "number",
        "integer": True,
        "_standard": True,
        "_getter": system.uptime,
    },
    "date": {
        "description": "The current system date and time.",
        "type": "number",
        "modifiable": system.date.has_set_date_support,
        # Clients take the date as modifiable, unless they get a definition that says otherwise
        "_standard": system.date.has_set_date_support,
        "_enabled": system.date.has_real_date_time,
        "_getter": lambda: int(time.time()),
        "_setter": lambda v: system.date.set_date(datetime.fromtimestamp(v, tz=UTC)),
    },
    "timezone": {
        "type": "string",
        "modifiable": True,
        "_schema": {"enum": system.date.get_timezones()},
        "_standard": True,
        "_enabled": system.date.has_timezone_support,
        "_getter": system.date.get_timezone,
        "_setter": system.date.set_timezone,
    },
    "wifi_ssid": {
        "type": "string",
        "max": 32,
        "modifiable": True,
        "_standard": True,
        "_enabled": system.net.has_wifi_support,
        "reconnect": True,
        "_getter": {
            "call": system.net.get_wifi_config,
            "key": "ssid",
        },
        "_setter": {
            "call": system.net.set_wifi_config,
            "key": "ssid",
        },
    },
    "wifi_key": {
        "type": "string",
        "max": 64,
        "modifiable": True,
        "sensitive": True,
        "_standard": True,
        "_enabled": system.net.has_wifi_support,
        "reconnect": True,
        "_getter": {
            "call": system.net.get_wifi_config,
            "key": "psk",
        },
        "_setter": {
            "call": system.net.set_wifi_config,
            "key": "psk",
        },
    },
    "wifi_bssid": {
        "type": "string",
        "pattern": r"^([a-fA-F0-9]{2}:[a-fA-F0-9]{2}:[a-fA-F0-9]{2}:[a-fA-F0-9]{2}:[a-fA-F0-9]{2}:[a-fA-F0-9]{2})?$",
        "modifiable": True,
        "_standard": True,
        "_enabled": system.net.has_wifi_support,
        "reconnect": True,
        "_getter": {
            "call": system.net.get_wifi_config,
            "key": "bssid",
        },
        "_setter": {
            "call": system.net.set_wifi_config,
            "key": "bssid",
        },
    },
    "wifi_bssid_current": {
        "type": "string",
        "modifiable": False,
        "_standard": True,
        "_enabled": system.net.has_wifi_support,
        "_getter": {
            "call": system.net.get_wifi_config,
            "key": "bssid_current",
        },
    },
    "wifi_signal_strength": {
        "type": "number",
        "modifiable": False,
        "_standard": True,
        "_enabled": system.net.has_wifi_support,
        "_getter": {
            "call": system.net.get_wifi_config,
            "key": "signal_strength_current",
            "transform": lambda v: int(v),
        },
    },
    "ip_address": {
        "type": "string",
        "pattern": r"^(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})?$",
        "modifiable": True,
        "_standard": True,
        "_enabled": system.net.has_ip_support,
        "reconnect": True,
        "_getter": {
            "call": system.net.get_ip_config,
            "key": "address",
        },
        "_setter": {
            "call": system.net.set_ip_config,
            "key": "address",
        },
    },
    "ip_netmask": {
        "type": "number",
        "min": 0,
        "max": 31,
        "integer": True,
        "modifiable": True,
        "_standard": True,
        "_enabled": system.net.has_ip_support,
        "reconnect": True,
        "_getter": {"call": system.net.get_ip_config, "key": "netmask", "transform": lambda v: int(v or 0)},
        "_setter": {"call": system.net.set_ip_config, "key": "netmask", "transform": lambda v: str(v)},
    },
    "ip_gateway": {
        "type": "string",
        "pattern": r"^(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})?$",
        "modifiable": True,
        "_standard": True,
        "_enabled": system.net.has_ip_support,
        "reconnect": True,
        "_getter": {
            "call": system.net.get_ip_config,
            "key": "gateway",
        },
        "_setter": {
            "call": system.net.set_ip_config,
            "key": "gateway",
        },
    },
    "ip_dns": {
        "type": "string",
        "pattern": r"^(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})?$",
        "modifiable": True,
        "_standard": True,
        "_enabled": system.net.has_ip_support,
        "reconnect": True,
        "_getter": {
            "call": system.net.get_ip_config,
            "key": "dns",
        },
        "_setter": {
            "call": system.net.set_ip_config,
            "key": "dns",
        },
    },
    "ip_address_current": {
        "type": "string",
        "modifiable": False,
        "_standard": True,
        "_enabled": system.net.has_ip_support,
        "_getter": {
            "call": system.net.get_ip_config,
            "key": "address_current",
        },
    },
    "ip_netmask_current": {
        "type": "number",
        "modifiable": False,
        "_standard": True,
        "_enabled": system.net.has_ip_support,
        "_getter": {"call": system.net.get_ip_config, "key": "netmask_current", "transform": lambda v: int(v or 0)},
    },
    "ip_gateway_current": {
        "type": "string",
        "modifiable": False,
        "_standard": True,
        "_enabled": system.net.has_ip_support,
        "_getter": {
            "call": system.net.get_ip_config,
            "key": "gateway_current",
        },
    },
    "ip_dns_current": {
        "type": "string",
        "modifiable": False,
        "_standard": True,
        "_enabled": system.net.has_ip_support,
        "_getter": {
            "call": system.net.get_ip_config,
            "key": "dns_current",
        },
    },
    "cpu_usage": {
        "type": "number",
        "min": 0,
        "max": 100,
        "modifiable": False,
        "_standard": True,
        "_getter": system.get_cpu_usage,
    },
    "mem_usage": {
        "type": "number",
        "min": 0,
        "max": 100,
        "modifiable": False,
        "_standard": True,
        "_getter": system.get_mem_usage,
    },
    "storage_usage": {
        "type": "number",
        "min": 0,
        "max": 100,
        "modifiable": False,
        "_standard": True,
        "_enabled": system.storage.has_storage_support,
        "_getter": system.storage.get_storage_usage,
    },
    "temperature": {
        "description": "The temperature of the device.",
        "type": "number",
        "modifiable": False,
        "min": lambda: settings.system.temperature.min,
        "max": lambda: settings.system.temperature.max,
        # Clients know the limits only if they get a definition that has them
        "_standard": False,
        "_enabled": system.temperature.has_temperature_support,
        "_getter": system.temperature.get_temperature,
    },
    "battery_level": {
        "type": "number",
        "min": 0,
        "max": 100,
        "modifiable": False,
        "_standard": True,
        "_enabled": system.battery.has_battery_support,
        "_getter": system.battery.get_battery_level,
    },
    "tick_interval": {
        "display_name": "Tick Interval",  # TODO: i18n
        "description": "The interval between two consecutive update ticks, in milliseconds.",  # TODO: i18n
        "type": "number",
        "min": 1,
        "integer": True,
        "modifiable": True,
        "group": "Advanced",
        "order": 730,
        "_standard": False,
        "_persisted": True,
        "_getter": lambda: settings.core.tick_interval,
        "_setter": lambda v: setattr(settings.core, "tick_interval", v),
    },
    "log_level": {
        "display_name": "Log Level",  # TODO: i18n
        "description": "The logging level.",  # TODO: i18n
        "type": "string",
        "modifiable": True,
        "group": "Advanced",
        "order": 740,
        "_standard": False,
        "_persisted": True,
        "choices": [
            {"display_name": "Debug", "value": "DEBUG"},
            {"display_name": "Info", "value": "INFO"},
            {"display_name": "Warning", "value": "WARNING"},
            {"display_name": "Error", "value": "ERROR"},
            {"display_name": "Critical", "value": "CRITICAL"},
        ],
        "_getter": lambda: logging.getLevelName(logging.getLogger().level),
        "_setter": _set_log_level,
    },
}


def load_dynamic_attrdef(name: str, params: dict[str, Any]) -> AttributeDefinition:
    params = params.copy()
    class_path = params.pop("driver")
    # The config may place any attribute, whatever its driver says
    layout = {k: params.pop(k) for k in ("group", "order") if k in params}

    logger.debug('creating device attribute "%s" with driver "%s"', name, class_path)
    try:
        attrdef_driver_class = dynload_utils.load_attr(class_path)
    except Exception:
        raise NoSuchDriver(class_path)

    return attrdef_driver_class(**params).to_attrdef() | layout


def load_dynamic_attrdefs() -> AttributeDefinitions:
    attrdefs = {}

    for params in settings.core.device_attrs:
        params = params.copy()
        name = params.pop("name")

        try:
            attrdef = load_dynamic_attrdef(name, params)
        except Exception:
            logger.exception('failed to load dynamic attribute "%s"', name)
            continue

        attrdefs[name] = attrdef

    return attrdefs


async def get_attrdefs() -> AttributeDefinitions:
    global _attrdefs_cache

    if _attrdefs_cache is None:
        logger.debug("initializing attribute definitions")
        _attrdefs_cache = await core_attrdefs.resolve(ATTRDEFS | load_dynamic_attrdefs())

    return _attrdefs_cache


async def get_schema(loose: bool = False) -> GenericJSONDict:
    global _schema

    # Use cached value, but only when `loose` is false, as `loose` schema is never cached
    if _schema is not None and not loose:
        return _schema

    schema = {"type": "object", "properties": {}, "additionalProperties": loose}

    for n, attrdef in (await get_attrdefs()).items():
        if attrdef.get("modifiable"):
            schema["properties"][n] = core_attrdefs.to_schema(attrdef)

    if not loose:
        _schema = schema

    return schema


async def get_attrs(disclose: bool = False) -> Attributes:
    """Return the attributes of the device, with the sensitive ones hidden unless `disclose` is true."""

    if _attrs_cache is None:
        async with _attrs_lock:
            # Another call may have read the attributes while this one was waiting
            if _attrs_cache is None:
                attrs, disclosed_attrs = await _read_attrs()
                return disclosed_attrs if disclose else attrs

    return (_disclosed_attrs_cache if disclose else _attrs_cache).copy()


async def refresh_attrs() -> None:
    """Read the attributes again. Until that is done, others get the previous values, so they don't have to wait."""

    async with _attrs_lock:
        try:
            await _read_attrs()
        except Exception:
            invalidate_attrs()
            raise


async def _read_attrs() -> tuple[Attributes, Attributes]:
    """Read and cache the attributes, and return them twice: with the sensitive ones hidden, and with all shown."""

    global _attrs_cache
    global _disclosed_attrs_cache

    token = _attrs_cache_token
    attrdefs = await get_attrdefs()

    # Do a first round to gather all required calls and ensure we only call each function once, caching its result
    call_results = {}
    for n, attrdef in attrdefs.items():
        getter = attrdef["_getter"]
        if isinstance(getter, dict):
            call = getter["call"]
            call_results[call] = None

    for call in call_results:
        result = call()
        if inspect.isawaitable(result):
            result = await result
        call_results[call] = result

    # Do a second round to prepare attribute values
    attrs = {}
    for n, attrdef in attrdefs.items():
        getter = attrdef["_getter"]
        if not getter:
            continue

        if isinstance(getter, dict):
            call = getter["call"]
            key = getter.get("key")
            transform = getter.get("transform")
            value = call_results[call]
            if key:
                value = value[key]
            if transform:
                value = transform(value)
        elif callable(getter):
            value = getter()
            if inspect.isawaitable(value):
                value = await value
        else:
            continue

        attrs[n] = value

    hidden_attrs = core_attrdefs.hide_sensitive(attrdefs, attrs)
    if token is _attrs_cache_token:
        _disclosed_attrs_cache = attrs
        _attrs_cache = hidden_attrs

    return hidden_attrs.copy(), attrs.copy()


async def set_attrs(attrs: Attributes, ignore_extra: bool = False) -> bool:
    """Set the given attributes and tell whether a reboot is required."""

    try:
        return await _set_attrs(attrs, ignore_extra)
    finally:
        invalidate_attrs()


async def _set_attrs(attrs: Attributes, ignore_extra: bool) -> bool:
    core_device_attrs = sys.modules[__name__]

    reboot_required = False
    attrdefs = await get_attrdefs()

    # Call getters first so that we have all current attribute values, needed for a complete setter argument list
    getter_call_results = {}
    for n, attrdef in attrdefs.items():
        getter = attrdef["_getter"]
        if isinstance(getter, dict):
            call = getter["call"]
            getter_call_results[call] = None

    for call in getter_call_results:
        result = call()
        if inspect.isawaitable(result):
            result = await result
        getter_call_results[call] = result

    call_values: dict[Callable, dict] = {}

    for n, value in attrs.items():
        try:
            attrdef = attrdefs[n]
        except KeyError:
            if ignore_extra:
                continue
            else:
                raise DeviceAttributeError("no-such-attribute", n) from None

        if not attrdef.get("modifiable"):
            if ignore_extra:
                continue
            else:
                raise DeviceAttributeError("attribute-not-modifiable", n)

        shown_value = core_attrdefs.hide_sensitive(attrdefs, {n: value})[n]
        logger.debug("setting device attribute %s = %s", n, json_utils.dumps(shown_value))

        reboot_required = reboot_required or attrdef.get("reconnect", False)

        # Used by `PUT /device` API call to restore passwords stored as hashes
        if n.endswith("_password_hash") and hasattr(core_device_attrs, n):
            # FIXME: Password set command cannot be called with hash, and we don't have clear-text password here.
            #        A solution would be to use sha256 crypt algorithm w/o salt for Unix password (watch for the special
            #        alphabet and for number of rounds defaulting to 5000)
            setattr(core_device_attrs, n, value)
            continue

        setter = attrdef["_setter"]
        if isinstance(setter, dict):
            call = setter["call"]
            key = setter.get("key")
            transform = setter.get("transform")
            if transform:
                value = transform(value)
            if key:
                call_values.setdefault(call, {})[key] = value
            else:
                result = call(value)
                if inspect.isawaitable(result):
                    await result
        else:
            result = setter(value)
            if inspect.isawaitable(result):
                await result

    # Actually do the calls with corresponding values
    for call, values in call_values.items():
        # Fill in any missing setter parameters using corresponding getter values
        for n, attrdef in attrdefs.items():
            getter = attrdef["_getter"]
            setter = attrdef.get("_setter")
            if not isinstance(getter, dict) or not isinstance(setter, dict) or setter["call"] is not call:
                continue
            call_result = getter_call_results.get(getter["call"])
            if not call_result:
                continue
            values.setdefault(setter["key"], call_result[setter["key"]])

        result = call(**values)
        if inspect.isawaitable(result):
            await result

    return reboot_required


def invalidate_attrs() -> None:
    global _attrs_cache
    global _attrs_cache_token

    _attrs_cache = None
    _attrs_cache_token = object()


def invalidate_attrdefs() -> None:
    global _to_json_attrdefs_cache
    global _attrdefs_cache

    _to_json_attrdefs_cache = None
    _attrdefs_cache = None


async def to_json() -> GenericJSONDict:
    global _to_json_attrdefs_cache

    if _to_json_attrdefs_cache is None:
        _to_json_attrdefs_cache = {
            n: core_attrdefs.to_json(d) for n, d in (await get_attrdefs()).items() if not d.get("_standard")
        }

    result: dict[str, Any] = await get_attrs()
    result["definitions"] = _to_json_attrdefs_cache

    return result


async def _attrs_update_loop() -> None:
    try:
        while True:
            try:
                await refresh_attrs()
                await device_events.trigger_update()
            except Exception:
                logger.exception("Error updating attributes")
            finally:
                await asyncio.sleep(ATTRS_UPDATE_INTERVAL)
    except asyncio.CancelledError:
        logger.debug("attributes update task cancelled")


async def init() -> None:
    global _attrs_update_task

    logger.debug("starting attributes update task")
    _attrs_update_task = asyncio.create_task(_attrs_update_loop())


async def cleanup() -> None:
    logger.debug("stopping attributes update task")
    if _attrs_update_task:
        _attrs_update_task.cancel()
        try:
            await _attrs_update_task
        except asyncio.CancelledError:
            pass
