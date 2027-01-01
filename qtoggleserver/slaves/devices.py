import asyncio
import hashlib
import logging
import random
import re
import time
import types

from collections.abc import Collection, ValuesView
from typing import Any, cast

from tornado.httpclient import AsyncHTTPClient, HTTPRequest

from qtoggleserver import persist
from qtoggleserver.conf import settings
from qtoggleserver.core import api as core_api
from qtoggleserver.core import attrdefs as core_attrdefs
from qtoggleserver.core import events as core_events
from qtoggleserver.core import port_prefixes
from qtoggleserver.core import ports as core_ports
from qtoggleserver.core import references as core_references
from qtoggleserver.core import responses as core_responses
from qtoggleserver.core.api import auth as core_api_auth
from qtoggleserver.core.device import attrs as core_device_attrs
from qtoggleserver.core.references import Renames
from qtoggleserver.core.typing import Attribute, Attributes, GenericJSONDict, NullablePortValue
from qtoggleserver.system import dns as system_dns
from qtoggleserver.utils import asyncio as asyncio_utils
from qtoggleserver.utils import json as json_utils
from qtoggleserver.utils import logging as logging_utils
from qtoggleserver.utils.parallel_caller import ParallelCaller
from qtoggleserver.utils.ports import PortReplaceEvents

from . import events, exceptions
from . import utils as slaves_utils
from .ports import SlavePort


_MAX_PARALLEL_API_CALLS = 2
_MAX_QUEUED_API_CALLS = 256
_INVALID_EXPRESSION_FIELD_RE = re.compile(r"^((device_)*expression)$")
_INVALID_HISTORY_FIELD_RE = re.compile(r"^((device_)*history_[a-z0-9_]+)$")
_FWUPDATE_POLL_INTERVAL = 30
_FWUPDATE_POLL_TIMEOUT = 600
_NO_EVENT_DEVICE_ATTRS = ["uptime", "date"]
# Events that may carry a port value, whose handlers need to know how old it is
_VALUE_EVENT_TYPES = ("value-change", "port-update")
_PORT_EVENT_TYPES = ("value-change", "port-update", "port-remove")
_DEFAULT_POLL_INTERVAL = 10
_TEMP_RENAME_DNS_TIMEOUT = 120

# Errors that tell the request never reached the slave
_UNREACHED_ERRORS = (
    core_responses.ConnectionRefused,
    core_responses.HostUnreachable,
    core_responses.NetworkUnreachable,
    core_responses.UnresolvableHostname,
)


_slaves_by_name: dict[str, Slave] = {}
_load_time: float = 0

# Slaves that are loaded, but not started yet, and whether they are enabled. Nobody else sees them until they start.
_loaded_slaves: list[tuple[Slave, bool]] = []

logger = logging.getLogger(__name__)


class Slave(logging_utils.LoggableMixin):
    def __init__(
        self,
        name: str | None,
        scheme: str,
        host: str,
        port: int,
        path: str,
        poll_interval: int = 0,
        listen_enabled: bool = False,
        admin_password: str | None = None,
        admin_password_hash: str | None = None,
        last_seen: int = 0,
        attrs: Attributes | None = None,
        webhooks: GenericJSONDict | None = None,
        reverse: GenericJSONDict | None = None,
        provisioning_attrs: set[str] | None = None,
        provisioning_webhooks: bool = False,
        provisioning_reverse: bool = False,
        error: str | None = None,
        replace_events: PortReplaceEvents | None = None,
        **kwargs,
    ) -> None:
        # The enabled value comes with kwargs but is ignored, as the slave will be explicitly enabled afterwards

        logging_utils.LoggableMixin.__init__(self, name, logger)
        if not name:
            self.set_logger_name(f"{host}:{port}")

        self._name: str | None = name
        self._scheme: str = scheme
        self._host: str = host
        self._port: int = port
        self._path: str = path
        self._poll_interval: int = poll_interval
        self._listen_enabled: bool = listen_enabled

        if admin_password is not None:
            self._admin_password_hash: str = hashlib.sha256(admin_password.encode()).hexdigest()
        else:
            self._admin_password_hash: str = admin_password_hash

        # Indicates the online status
        self._enabled: bool = False

        # Indicates the online status
        self._online: bool = False

        # Tells users why the slave was disabled, if they haven't done so themselves
        self._error: str | None = error

        # Used to tell initial offline -> online transition from subsequent transitions
        self._initial_online: bool = True

        # Timestamp when we last heard from this device
        self._last_seen: int = last_seen

        # Indicates whether all data required for this slave is present locally
        self._ready: bool = False

        # API call throttling
        self._parallel_api_caller = ParallelCaller(_MAX_PARALLEL_API_CALLS, _MAX_QUEUED_API_CALLS)

        # Indicates the listening session id, or None if no listen client is active
        self._listen_session_id: str | None = None
        self._listen_task: asyncio.Task | None = None

        # Polling mechanism
        self._poll_started: bool = False
        self._poll_task: asyncio.Task | None = None
        self._poll_offline_counter: int = 0

        # Sends the events about added ports, if this slave takes the place of one with another name
        self._replace_events: PortReplaceEvents | None = replace_events

        # Attributes cache
        self._cached_attrs: Attributes = attrs or {}

        # Webhooks parameters cache
        self._cached_webhooks: GenericJSONDict = webhooks or {}

        # Reverse API calls cache
        self._cached_reverse: GenericJSONDict = reverse or {}

        # Names of attributes that have been changed while device was offline and have to be provisioned later
        self._provisioning_attrs: set[str] = set(provisioning_attrs or [])

        # Whether webhooks params have been changed while device was offline and have to be provisioned later
        self._provisioning_webhooks: bool = bool(provisioning_webhooks)

        # Whether reverse params have been changed while device was offline and have to be provisioned later
        self._provisioning_reverse: bool = bool(provisioning_reverse)

        # Used to schedule provisioning + local update for permanently offline slaves
        self._provisioning_timeout_task: asyncio.Task | None = None

        # The latest call per method and path; a newer one stops a pending retry, so an old write can't override it
        self._last_api_call_refs: dict[tuple[str, str], dict] = {}

        # Cached URL
        self._url: str | None = None

        # Handles firmware update progress
        self._fwupdate_poll_task: asyncio.Task | None = None

        # True while device is being reset (rebooted) via master, None while waiting for device to go offline
        self._resetting: bool | None = False

        self._save_lock: asyncio.Lock = asyncio.Lock()

    def __str__(self) -> str:
        if self._name:
            return f"slave {self._name} at {self.get_url()}"
        else:
            return f"slave at {self.get_url()}"

    def __eq__(self, s: Slave) -> bool:
        return (
            self._scheme == s.get_scheme()
            and self._host == s.get_host()
            and self._port == s.get_port()
            and self._path == s.get_path()
        )

    def get_url(self, path: str | None = None) -> str:
        if path:
            url = self.get_url()
            while url.endswith("/"):
                url = url[:-1]

            return url + path

        if not self._url:
            if self._scheme == "http" and self._port == 80 or self._scheme == "https" and self._port == 443:
                self._url = f"{self._scheme}://{self._host}{self._path}"
            else:
                self._url = f"{self._scheme}://{self._host}:{self._port}{self._path}"

        return self._url

    def get_cached_attr(self, name: str) -> Attribute | None:
        return self._cached_attrs.get(name)

    def get_cached_attrs(self) -> Attributes:
        """Return the attributes of the slave, with the sensitive ones hidden. The master keeps the actual values that
        older slaves show, and those that it still has to provision."""

        return slaves_utils.hide_sensitive(self._cached_attrs)

    def drop_hidden_by_master(self, attrs: Attributes) -> Attributes:
        """Return a copy of `attrs` without the values that only the master hides. A client that restores the slave
        sends them back, and they would replace the actual ones."""

        hidden_names = {n for n, v in self.get_cached_attrs().items() if v != self._cached_attrs[n]}

        return {n: v for n, v in attrs.items() if n not in hidden_names or v != core_attrdefs.HIDDEN_VALUE}

    async def update_cached_attrs(self, attrs: Attributes, partial: bool = False) -> None:
        # If the name has changed remove the device and re-add the device from scratch

        if attrs.get("name"):
            name = attrs["name"]
            if name != self._name:
                if self._name is not None:
                    self.debug("detected name change to %s", name)

                    # Upon renaming, what be basically do is remove the existing device and add it from scratch.
                    # This is being taken care of by the following handle_rename() calls, respectively.
                    replace_events = await self._handle_rename(name)
                    asyncio_utils.fire_and_forget(_handle_rename(self, name, replace_events))

                    raise exceptions.DeviceRenamed(self)
                else:
                    self.debug("got real name: %s", name)
                    self._name = name
                    self.set_logger_name(name)

        if partial:
            self._cached_attrs.update(attrs)
        else:
            self._cached_attrs = attrs

    async def _handle_rename(self, new_name: str) -> PortReplaceEvents:
        """Return what must be told about the ports, once the slave is added back."""

        ports = self._get_local_ports()
        replace_events = await PortReplaceEvents.remember(ports)

        # Disable device before removing it
        if self.is_enabled():
            await self.disable(trigger_port_events=False)

            # We have to trigger an update event here, to inform consumers about disabling
            await self.trigger_update()

        try:
            self.check_name(new_name)
        except exceptions.DeviceAlreadyExists as e:
            self.error("can't be renamed: %s", e)
            self._error = (
                f'The device is now called "{new_name}", a name that is already used by another device, a peripheral '
                f"or other ports."
            )
            await self.save()
            await self.trigger_update()
            await replace_events.trigger_not_loaded()
            raise

        # None of the ports is loaded by now, since the slave is disabled
        try:
            # Those that were loaded may not be saved yet
            port_ids = {port.get_id() for port in ports}
            port_ids |= set(await core_ports.get_unloaded_ids(self._name, SlavePort.PERSIST_COLLECTION))
            new_port_ids = {i: f"{new_name}{i[len(self._name) :]}" for i in sorted(port_ids)}
            await core_ports.move_port_data(new_port_ids, SlavePort.PERSIST_COLLECTION)
            replace_events.set_new_ids(new_port_ids)
        except Exception:
            logger.exception("renaming ports persisted data failed")
            new_port_ids = {}
        await replace_events.trigger_removed()

        # All at once, so that whatever refers to both the slave and its ports only changes once
        await core_references.replace(Renames(port_ids=new_port_ids, slave_names={self._name: new_name}))

        return replace_events

    def check_name(self, name: str) -> None:
        """Raise `DeviceAlreadyExists` if this slave can't have the name, or its subclass `DeviceNameReserved` if only
        the port id prefix is a problem."""

        if name == core_device_attrs.name or _slaves_by_name.get(name, self) is not self:
            raise exceptions.DeviceAlreadyExists(name)

        try:
            port_prefixes.check(name, self)
        except port_prefixes.PrefixInUse as e:
            raise exceptions.DeviceNameReserved(name, e.prefix) from e

    def get_name(self) -> str:
        return self._name

    def get_pretty_name(self) -> str:
        # This one is used in templates
        return self._cached_attrs.get("display_name") or self._name

    def get_scheme(self) -> str:
        return self._scheme

    def get_host(self) -> str:
        return self._host

    def get_port(self) -> int:
        return self._port

    def get_path(self) -> str:
        return self._path

    def get_admin_password_hash(self) -> str:
        return self._admin_password_hash

    def set_admin_password(self, admin_password: str) -> None:
        self._admin_password_hash = hashlib.sha256(admin_password.encode()).hexdigest()

    def is_ready(self) -> bool:
        return self._ready

    def is_online(self) -> bool:
        return self._online

    def update_last_seen(self) -> None:
        self._last_seen = int(time.time())

    def is_enabled(self) -> bool:
        return self._enabled

    async def enable(self) -> None:
        if self._enabled:
            return

        self.debug("enabling device")
        self._enabled = True
        self._error = None
        self._ready = False
        self._online = False

        # Start polling/listening mechanism
        if self._poll_interval:
            self._start_polling()
        elif self._listen_enabled:
            self._start_listening()

        # For permanently offline devices, we can't do an initial port discovery. We will need to load ports from
        # persisted data.
        #
        # We can't await for the _load_ports() result, because we expect callers of enable() to generate
        # slave-device-update events, and we want any port-related events generated by _load_ports() to come after.
        if self.is_permanently_offline() and self._name:
            # After a rename, what wasn't loaded before is usually from ports that the slave doesn't have anymore
            skip_ids = self._replace_events.get_not_loaded_ids() if self._replace_events else set()
            asyncio_utils.fire_and_forget(self._load_ports(skip_ids))

    async def disable(self, trigger_port_events: bool = True) -> None:
        if not self._enabled:
            return

        self.debug("disabling device")
        self._enabled = False
        self._ready = False

        # Stop listening
        if self._listen_session_id:
            self._stop_listening()

        # Stop polling
        if self._poll_started:
            self._stop_polling()

        # Remove ports
        self.debug("removing ports")
        for port in self._get_local_ports():
            await port.remove(persisted_data=False, trigger_event=trigger_port_events)

        # Mark offline
        self._online = False

    def set_poll_interval(self, poll_interval: int | None) -> None:
        if self._poll_interval == poll_interval:
            return

        was_permanently_offline = self.is_permanently_offline()
        self._poll_interval = poll_interval
        self._handle_permanently_offline_change(was_permanently_offline)

        if poll_interval:
            self.debug("polling interval set to %ss", poll_interval)

            if not self._poll_started and self._enabled:
                self._start_polling()
        else:
            self.debug("polling disabled")
            if self._poll_started:
                self._stop_polling()

            if self._online:
                # Take offline
                self._online = False
                asyncio_utils.fire_and_forget(self._handle_offline())

    def get_poll_interval(self) -> int | None:
        return self._poll_interval

    def enable_listen(self) -> None:
        if self._listen_enabled:
            return  # already enabled

        self.debug("listening enabled")

        was_permanently_offline = self.is_permanently_offline()
        self._listen_enabled = True
        self._handle_permanently_offline_change(was_permanently_offline)
        if not self._listen_session_id and self._enabled:
            self._start_listening()

    def disable_listen(self) -> None:
        if not self._listen_enabled:
            return  # not enabled

        self.debug("listening disabled")

        was_permanently_offline = self.is_permanently_offline()
        self._listen_enabled = False
        self._handle_permanently_offline_change(was_permanently_offline)
        if self._listen_session_id:
            self._stop_listening()

        if self._online:
            # Take offline
            self._online = False
            asyncio_utils.fire_and_forget(self._handle_offline())

    def is_listen_enabled(self) -> bool:
        return self._listen_enabled

    def is_permanently_offline(self) -> bool:
        return self._poll_interval == 0 and not self._listen_enabled

    def _handle_permanently_offline_change(self, was_permanently_offline: bool) -> None:
        """Refresh the ports when the slave starts or stops being permanently offline, since `online` depends on it."""

        if self.is_permanently_offline() == was_permanently_offline:
            return

        for port in self._get_local_ports():
            port.update_expires()
            port.invalidate_attr("online")
            if port.is_enabled() and port.is_loaded():
                asyncio_utils.fire_and_forget(port.trigger_update())

    async def wait_online(self, timeout: int) -> None:
        for _ in range(timeout):
            if self._online:
                return

            await asyncio.sleep(1)

        raise TimeoutError("Timeout waiting for device to come online")

    def to_json(self) -> GenericJSONDict:
        provisioning = list(self._provisioning_attrs)
        if self._provisioning_webhooks:
            provisioning.append("webhooks")
        if self._provisioning_reverse:
            provisioning.append("reverse")

        return {
            "enabled": self._enabled,
            "name": self._name,
            "scheme": self._scheme,
            "host": self._host,
            "port": self._port,
            "path": self._path,
            "admin_password_hash": self._admin_password_hash,
            "poll_interval": self._poll_interval,
            "listen_enabled": self._listen_enabled,
            "last_seen": self._last_seen,
            "online": self._online,
            "error": self._error,
            "provisioning": provisioning,
            "attrs": self.get_cached_attrs(),
        }

    def prepare_for_save(self) -> GenericJSONDict:
        return {
            "enabled": self._enabled,
            "name": self._name,
            "scheme": self._scheme,
            "host": self._host,
            "port": self._port,
            "path": self._path,
            "admin_password_hash": self._admin_password_hash,
            "poll_interval": self._poll_interval,
            "listen_enabled": self._listen_enabled,
            "last_seen": self._last_seen,
            "error": self._error,
            "attrs": self._cached_attrs.copy(),
            "webhooks": self._cached_webhooks.copy(),
            "reverse": self._cached_reverse.copy(),
            "provisioning_attrs": sorted(self._provisioning_attrs),
            "provisioning_webhooks": self._provisioning_webhooks,
            "provisioning_reverse": self._provisioning_reverse,
        }

    async def save(self) -> None:
        self.debug("saving device")

        async with self._save_lock:
            await persist.replace("slaves", self._name, self.prepare_for_save())

    async def cleanup(self) -> None:
        self.debug("cleaning up")

        # Stop listening
        if self._listen_session_id:
            self._stop_listening()
            try:
                await self._listen_task
            except asyncio.CancelledError:
                pass
            self.debug("listening stopped")

        # Stop polling
        if self._poll_started:
            self._stop_polling()
            try:
                await self._poll_task
            except asyncio.CancelledError:
                pass
            self.debug("polling mechanism stopped")

        # Stop fwupdate pool loop
        if self._fwupdate_poll_task and not self._fwupdate_poll_task.done():
            self._fwupdate_poll_task.cancel()
            try:
                await self._fwupdate_poll_task
            except asyncio.CancelledError:
                pass

        # Stop parallel API caller
        await self._parallel_api_caller.stop()

    async def _load_ports(self, skip_ids: Collection[str] = ()) -> None:
        self.debug("loading persisted ports")
        port_data_list = await persist.query(SlavePort.PERSIST_COLLECTION, fields=["id"])
        port_ids = [d["id"] for d in port_data_list if d["id"] not in skip_ids]
        my_port_ids = [id_[len(self._name) + 1 :] for id_ in port_ids if id_.startswith(f"{self._name}.")]

        for id_ in my_port_ids:
            try:
                await self._add_port(attrs={"id": id_})
            except Exception as e:
                self.error("failed to load port %s: %s", id_, e)

    async def _save_ports(self) -> None:
        self.debug("persisting ports")
        ports = self._get_local_ports()
        for port in ports:
            await port.save()

    async def remove(self, ports_data: bool = True, trigger_event: bool = True) -> None:
        """Remove the slave, along with the saved data of its ports, unless told otherwise."""

        self._enabled = False
        self._ready = False

        await self.cleanup()

        self.debug("removing ports")
        for port in self._get_local_ports():
            await port.remove(persisted_data=ports_data)

        # Also remove persisted port data belonging to this device for ports that are no longer present on this slave
        if ports_data:
            port_data_list = await persist.query(SlavePort.PERSIST_COLLECTION, fields=["id"])
            for d in port_data_list:
                if d["id"].startswith(f"{self._name}."):
                    await persist.remove(SlavePort.PERSIST_COLLECTION, {"id": d["id"]})

        self.debug("removing device")
        await persist.remove("slaves", filt={"id": self._name})

        if trigger_event:
            await self.trigger_remove()

    async def trigger_add(self, old_name: str | None = None) -> None:
        await core_events.trigger(events.SlaveDeviceAdd(self, old_name=old_name))

    async def trigger_remove(self) -> None:
        await core_events.trigger(events.SlaveDeviceRemove(self))

    async def trigger_update(self) -> None:
        await core_events.trigger(events.SlaveDeviceUpdate(self))

    async def api_call(
        self, method: str, path: str, body: Any = None, timeout: int | None = None, retry_counter: int | None = 0
    ) -> Any:
        return await self._parallel_api_caller.call(self._api_call, method, path, body, timeout, retry_counter)

    async def _api_call(
        self, method: str, path: str, body: Any = None, timeout: int | None = None, retry_counter: int | None = 0
    ) -> Any:
        if method == "GET":
            body = None

        url = self.get_url(path)
        body_str = json_utils.dumps(body) if body is not None else None

        ref = self._last_api_call_refs[(method, path)] = {}

        http_client = AsyncHTTPClient()
        headers = {
            "Content-Type": json_utils.JSON_CONTENT_TYPE,
            "Authorization": core_api_auth.make_auth_header(
                core_api_auth.ORIGIN_CONSUMER, username="admin", password_hash=self._admin_password_hash
            ),
        }

        if timeout is None:
            timeout = settings.slaves.timeout

        request = HTTPRequest(
            url, method, headers=headers, body=body_str, connect_timeout=timeout, request_timeout=timeout
        )

        self.debug("calling API function %s %s", method, path)

        try:
            response = await http_client.fetch(request, raise_error=False)
        except Exception as e:
            # We need to catch exceptions here even though raise_error is False, because it only affects HTTP errors
            response = types.SimpleNamespace(error=e, code=599)

        try:
            response_body = core_responses.parse(response)
        except core_responses.Error as e:
            # An error answered by the slave itself still shows that it is reachable
            if isinstance(e, core_responses.HTTPError):
                self.update_last_seen()

            e = self.intercept_error(e)

            msg = f"api call {method} {path} on {self} failed: {e} (body={body_str or ''})"

            if (
                (retry_counter is not None)
                and (retry_counter < settings.slaves.retry_count)
                and _is_retriable(e)
                and self._enabled
            ):
                msg += f", retrying in {settings.slaves.retry_interval} seconds"
                self.error(msg)

                await asyncio.sleep(settings.slaves.retry_interval)

                # Retry in place: going through the parallel caller again would wait for a slot this call still holds
                if ref is self._last_api_call_refs.get((method, path)) and self._enabled:
                    return await self._api_call(method, path, body, timeout, retry_counter + 1)

                self.debug("not retrying api call %s %s: a newer one started or the slave was disabled", method, path)
            else:
                self.error(msg)

            raise e  # noqa: TRY201
        else:
            self.debug("api call %s %s succeeded", method, path)

            self.update_last_seen()
            await self.intercept_response(method, path, body, response_body)

            return response_body

    def _start_listening(self) -> None:
        if self._listen_session_id:
            self.warning("listening client already active")

            return

        h = hashlib.sha1(str(int(time.time() * 1000) + random.randint(0, 10000)).encode()).hexdigest()[:8]
        # Session ids may only have letters, digits and dashes, but device names may also have underscores
        self._listen_session_id = f"{core_device_attrs.name.lower().replace('_', '-')}-{h}"
        # COMPAT: older implementations refuse session ids longer than 32 characters
        self._listen_session_id = self._listen_session_id[:32]

        self.debug("starting listening mechanism (%s)", self._listen_session_id)

        self._listen_task = asyncio.create_task(self._listen_loop())

    def _stop_listening(self) -> None:
        if not self._listen_session_id:
            self.warning("listening client not active")

            return

        self.debug("stopping listening mechanism (%s)", self._listen_session_id)

        self._listen_session_id = None
        if self._listen_task is not asyncio.current_task():  # it ends by itself after handling a rename
            self._listen_task.cancel()

    def _start_polling(self) -> None:
        if self._poll_started:
            self.warning("polling already active")

            return

        self._poll_started = True

        self.debug("starting polling mechanism")

        self._poll_task = asyncio.create_task(self._poll_loop())

    def _stop_polling(self) -> None:
        if not self._poll_started:
            self.warning("polling not active")

            return

        self.debug("stopping polling mechanism")

        self._poll_started = False
        if self._poll_task is not asyncio.current_task():  # it ends by itself after handling a rename
            self._poll_task.cancel()

    def _start_fwupdate_polling(self) -> None:
        if self._fwupdate_poll_task:
            self.warning("fwupdate polling already active")

            return

        self.debug("starting fwupdate polling")

        self._fwupdate_poll_task = asyncio.create_task(self._fwupdate_poll_loop())

    def _stop_fwupdate_polling(self) -> None:
        if not self._fwupdate_poll_task:
            self.warning("fwupdate polling not active")

            return

        self.debug("stopping fwupdate polling")

        self._fwupdate_poll_task.cancel()

    async def _add_port(self, attrs: Attributes) -> core_ports.BasePort:
        self.debug("adding port %s", attrs["id"])

        port_args = {"slave": self, "attrs": attrs}
        port = await core_ports.load_one(SlavePort, port_args, trigger_add=self._replace_events is None)
        if self._replace_events:
            await self._replace_events.trigger_loaded(port)

        return port

    async def fetch_and_update_device(self) -> None:
        self.debug("fetching device attributes")

        just_added = self._name is None

        # Fetch remote attributes
        try:
            attrs = await self.api_call("GET", "/device")
        except Exception as e:
            self.error("failed to fetch device attributes: %s", e)
            raise

        name = attrs.get("name")
        if not name:
            self.error("invalid device")
            raise exceptions.InvalidDevice()

        self._keep_provisioning_attrs(attrs)
        await self.update_cached_attrs(attrs)

        if just_added:
            self.check_name(name)

    async def fetch_and_update_ports(self) -> None:
        self.debug("fetching ports")
        started_ms = int(time.time() * 1000)
        try:
            port_attrs = await self.api_call("GET", "/ports")
        except Exception as e:
            self.error("failed to fetch ports: %s", e)

            raise

        # At this point we have all remote information we need about ports

        await self._handle_missed_port_renames(port_attrs)

        local_ports = self._get_local_ports()
        local_ports_by_id = {p.get_remote_id(): p for p in local_ports}

        attrs_by_id = {p.get("id"): p for p in port_attrs}

        # Update existing ports
        for port_id, attrs in attrs_by_id.items():
            port = local_ports_by_id.get(port_id)
            if not port:
                continue

            await self._handle_port_update(timestamp_ms=started_ms, **attrs)

        # Added ports
        for port_id, attrs in attrs_by_id.items():
            if port_id in local_ports_by_id:
                continue

            self.debug("port %s present remotely but not locally", port_id)
            try:
                await self._add_port(attrs)
            except Exception as e:
                self.error("failed to add port %s: %s", port_id, e)

        # Removed ports
        for port_id, port in local_ports_by_id.items():
            if port_id in attrs_by_id:
                continue

            self.debug("port %s present locally but not remotely", port_id)
            await port.remove(persisted_data=False)

        await self._save_ports()

    def _get_local_ports(self) -> list[SlavePort]:
        return [
            port
            for port in core_ports.get_all()
            if port.get_id().startswith(f"{self._name}.") and isinstance(port, SlavePort)
        ]

    async def _listen_loop(self) -> None:
        # The initial listen API call is used to determine the reachability (the online status) of a slave
        keep_alive = 1

        # Used to drop orphaned listen responses (belonging to requests made before a session id update)
        requested_session_id = self._listen_session_id

        # Used to count the number of failed listen retries before considering the device offline
        offline_counter = 0

        # Events missing from a listen response are newer than the request that got it. The session is new, so the
        # first request gets no older events.
        events_since_ms = None

        while True:
            try:
                if not self._listen_session_id:
                    break

                if self not in _slaves_by_name.values():
                    self.warning("exiting listen loop for dangling slave device")
                    break

                url = self.get_url(f"/listen?timeout={keep_alive}")
                headers = {
                    "Content-Type": json_utils.JSON_CONTENT_TYPE,
                    "Authorization": core_api_auth.make_auth_header(
                        core_api_auth.ORIGIN_CONSUMER, username="admin", password_hash=self._admin_password_hash
                    ),
                    "Session-Id": self._listen_session_id,
                }

                http_client = AsyncHTTPClient()
                request = HTTPRequest(
                    url,
                    "GET",
                    headers=headers,
                    connect_timeout=settings.slaves.timeout,
                    request_timeout=settings.slaves.timeout + settings.slaves.keepalive,
                )

                self.debug("calling API function GET /listen")

                started_ms = int(time.time() * 1000)
                if events_since_ms is None:
                    events_since_ms = started_ms

                try:
                    response = await http_client.fetch(request, raise_error=False)
                except Exception as e:
                    # We need to catch exceptions here even though raise_error is False, because it only affects HTTP
                    # errors
                    response = types.SimpleNamespace(error=e, code=599)

                # Ignore response to older or mismatching listen requests
                if self._listen_session_id != requested_session_id:
                    self.debug("ignoring listen response to older session (%s)", requested_session_id)
                    break

                if not self._listen_session_id:
                    break

                try:
                    received_events = core_responses.parse(response)
                except core_responses.Error as e:
                    offline_counter += 1
                    if isinstance(e, core_responses.HTTPError):
                        self.update_last_seen()  # the slave answered, even if with an error

                    self.error(
                        "api call GET /listen failed: %s, retrying in %s seconds", e, settings.slaves.retry_interval
                    )

                    if (self._online and offline_counter > settings.slaves.retry_count) or (self._resetting is None):
                        self._online = False
                        await self._handle_offline()

                    await asyncio.sleep(settings.slaves.retry_interval)

                    # Fast keep-alive
                    keep_alive = 1
                else:
                    self.debug("api call GET /listen succeeded")

                    self.update_last_seen()

                    # Switch to normal keep-alive
                    keep_alive = settings.slaves.keepalive
                    needs_save_ports = False

                    for event in received_events:
                        if not self._listen_session_id:  # a previous event has disabled the slave
                            break

                        # The ports may not be added yet. Going online fetches them all anyway, so these are stale.
                        # That doesn't tell about renames, which also work without the port.
                        if not self._online and event["type"] in _PORT_EVENT_TYPES:
                            self.debug("ignoring event of type %s while offline", event["type"])
                            continue

                        try:
                            await self.handle_event(event, events_since_ms)
                            if event["type"] in ("port-add", "port-remove", "port-rename", "port-update"):
                                needs_save_ports = True
                        except exceptions.DeviceRenamed:
                            self.debug("ignoring device renamed exception")
                            break
                        except Exception:
                            self.error("handling event failed", exc_info=True)

                    events_since_ms = started_ms

                    # handle_event() indirectly stopped listening or removed this slave; this happens when the slave
                    # device is renamed
                    if self not in _slaves_by_name.values() or not self._listen_session_id:
                        break

                    if not self._online:
                        offline_counter = 0
                        self._online = True
                        await self._handle_online()

                        if not self._online and self._listen_session_id:
                            self.warning(
                                "device did not successfully go online, retrying in %s seconds",
                                settings.slaves.retry_interval,
                            )

                            await asyncio.sleep(settings.slaves.retry_interval)

                            # Fast keep-alive
                            keep_alive = 1
                    else:  # still online
                        if needs_save_ports:
                            await self._save_ports()

                        if offline_counter:
                            # The slave may have restarted, or its answer may have got lost, along with some events
                            try:
                                await self.handle_event({"type": "full-update"}, started_ms)
                                offline_counter = 0
                            except Exception:
                                self.debug("fetching everything again after the next listen request")
            except asyncio.CancelledError:
                self.debug("listen task cancelled")
                break

    async def _poll_loop(self) -> None:
        interval = 0  # never wait when start polling

        while True:
            try:
                await asyncio.sleep(interval)
                interval = await self._poll_once()

                if not interval:
                    break
            except asyncio.CancelledError:
                self.debug("poll task cancelled")
                break

    async def _poll_once(self) -> int:
        # We have to use try ... except blocks quite aggressively here, because we do not want any error that may occur
        # to stop our poll loop

        if not self._poll_started:
            return 0

        if self not in _slaves_by_name.values():
            self.warning("exiting polling loop for dangling slave device")
            return 0

        self.debug("polling device")

        try:
            # No retries here: the poll loop counts failures itself, to tell when the slave goes offline
            attrs = await self.api_call("GET", "/device", retry_counter=None)
        except Exception as e:
            self.error("failed to poll device: %s", e)

            self._poll_offline_counter += 1

            if (self._online and self._poll_offline_counter > settings.slaves.retry_count) or (self._resetting is None):
                self._online = False
                await self._handle_offline()

            return settings.slaves.retry_interval

        added_names = [n for n in attrs if n not in self._cached_attrs]
        removed_names = [n for n in self._cached_attrs if n not in attrs]
        changed_names = [n for n in self._cached_attrs if (n in attrs) and (attrs[n] != self._cached_attrs[n])]

        shown_attrs = slaves_utils.hide_sensitive(attrs)
        shown_cached_attrs = self.get_cached_attrs()

        for name in added_names:
            self.debug("detected new attribute: %s = %s", name, json_utils.dumps(shown_attrs[name]))

        for name in removed_names:
            self.debug("detected removed attribute: %s", name)

        for name in changed_names:
            if name == "definitions":
                self.debug("detected attribute definitions change")
            else:
                self.debug(
                    "detected attribute change: %s = %s -> %s",
                    name,
                    json_utils.dumps(shown_cached_attrs[name]),
                    json_utils.dumps(shown_attrs[name]),
                )

        if removed_names or added_names or changed_names:
            try:
                await self._handle_device_update(**attrs)
            except exceptions.DeviceAlreadyExists:
                # When DeviceAlreadyExists is raised, we expect the slave to be disabled; therefore we exit the polling
                # loop right away
                return 0
            except exceptions.DeviceRenamed:
                # When DeviceRenamed is raised, we have to break the polling loop right away, because another slave
                # device has been added in place of this one
                return 0
            except Exception as e:
                self.error("failed to update device: %s", e)

        # If we reach this point, we can consider the slave device online

        if not self._online:
            self._poll_offline_counter = 0
            self._online = True
            await self._handle_online()

            if not self._online:
                self.warning(
                    "device did not successfully go online, retrying in %s seconds", settings.slaves.retry_interval
                )

                return settings.slaves.retry_interval

        # Don't poll ports unless device is ready
        if not self._ready:
            return self._poll_interval

        # Polling could have been stopped in the meantime
        if not self._poll_started:
            return 0

        self.debug("polling ports")

        started_ms = int(time.time() * 1000)
        try:
            ports = await self.api_call("GET", "/ports", retry_counter=None)
        except Exception as e:
            self.error("failed to poll ports: %s", e)

            if self._online:
                self._online = False
                await self._handle_offline()

            return settings.slaves.retry_interval

        needs_save_ports = False

        try:
            await self._handle_missed_port_renames(ports)
        except Exception as e:
            # Going on would add the renamed ports as new ones, so their renames would never be found
            self.error("failed to look for renamed ports: %s", e)

            return settings.slaves.retry_interval

        local_ports = self._get_local_ports()
        local_ports_by_id = {p.get_remote_id(): p for p in local_ports}

        # Port values are also present among attrs when requesting GET /ports; we need to separate them
        attrs_by_id = {p["id"]: p for p in ports}
        values_by_id = {id_: attrs.pop("value", None) for id_, attrs in attrs_by_id.items()}

        added_ids = [i for i in attrs_by_id if i not in local_ports_by_id]
        removed_ids = [i for i in local_ports_by_id if i not in attrs_by_id]

        for id_ in added_ids:
            self.debug("detected new port: %s", id_)
            try:
                await self._handle_port_add(**attrs_by_id[id_])
                needs_save_ports = True
            except Exception as e:
                self.error("failed to add polled port %s: %s", id_, e)

        for id_ in removed_ids:
            self.debug("detected port removal: %s", id_)

            try:
                await self._handle_port_remove(id_)
                needs_save_ports = True
            except Exception as e:
                self.error("failed to remove polled port %s: %s", id_, e)

        for id_, local_port in local_ports_by_id.items():
            attrs = attrs_by_id.get(id_)
            if not attrs:
                continue

            local_attrs = local_port.get_cached_attrs()

            added_names = [n for n in attrs if n not in local_attrs]
            removed_names = [n for n in local_attrs if n not in attrs]
            changed_names = [n for n in local_attrs if n in attrs and attrs[n] != local_attrs[n]]

            for name in added_names:
                local_port.debug("detected new attribute: %s = %s", name, json_utils.dumps(attrs[name]))

            for name in removed_names:
                local_port.debug("detected removed attribute: %s", name)

            for name in changed_names:
                if name == "definitions":
                    local_port.debug("detected attribute definitions change")
                else:
                    local_port.debug(
                        "detected attribute change: %s = %s -> %s",
                        name,
                        json_utils.dumps(local_attrs[name]),
                        json_utils.dumps(attrs[name]),
                    )

            if removed_names or added_names or changed_names:
                try:
                    await self._handle_port_update(timestamp_ms=started_ms, **attrs)
                    needs_save_ports = True
                except Exception as e:
                    self.error("failed to update polled port %s: %s", id_, e)

            old_value = local_port.get_last_remote_value()
            new_value = values_by_id.get(id_)
            if old_value != new_value:
                try:
                    await self._handle_value_change(id_, new_value, old_value, timestamp_ms=started_ms)
                except Exception as e:
                    self.error("failed to update polled port %s value: %s", id_, e)

        if needs_save_ports:
            try:
                await self._save_ports()
            except Exception as e:
                self.error("failed to save polled ports: %s", e)

        return self._poll_interval

    async def _fwupdate_poll_loop(self) -> None:
        counter = _FWUPDATE_POLL_TIMEOUT / _FWUPDATE_POLL_INTERVAL

        while True:
            try:
                await asyncio.sleep(_FWUPDATE_POLL_INTERVAL)
                if not counter:
                    self.error("timeout waiting for device to come up after firmware update")
                    break  # we give up waiting for device to come up

                # Requesting GET /firmware will call the intercept_request() method and will cancel the loop when done
                try:
                    await self.api_call("GET", "/firmware")
                except Exception:  # noqa: S110
                    pass

                counter -= 1
            except asyncio.CancelledError:
                self.debug("fwupdate poll task cancelled")
                break

        # Clear task reference when exiting the task loop
        self._fwupdate_poll_task = None

    async def handle_event(self, event: GenericJSONDict, timestamp_ms: int) -> None:
        """Handle an event from the slave, which generated it at `timestamp_ms` or later."""

        event_name = re.sub(r"[^\w]", "_", event["type"])
        method_name = f"_handle_{event_name}"
        method = getattr(self, method_name, None)
        if not method:  # the master has no use for it, such as for events about the slave's own slaves
            self.debug("ignoring event of type %s", event["type"])
            return

        params = event.get("params", {})
        if event["type"] in _VALUE_EVENT_TYPES:
            params = dict(params, timestamp_ms=timestamp_ms)

        self.debug("handling event of type %s", event["type"])
        try:
            await method(**params)
        except exceptions.DeviceRenamed:
            # Treat DeviceRenamed as an expected exception, do not log anything but forward it
            raise
        except Exception as e:
            self.error("handling event of type %s failed: %s", event["type"], e, exc_info=True)
            raise

    async def _handle_value_change(
        self, id: str, value: NullablePortValue, old_value: NullablePortValue = None, *, timestamp_ms: int
    ) -> None:
        local_id = f"{self._name}.{id}"
        port = core_ports.get(local_id)
        if not port or not isinstance(port, SlavePort):
            raise exceptions.PortNotFound(self, local_id)

        if port.get_provisioning_value() is not None:
            self.debug("ignoring value-change event of %s due to pending provisioning value", port)
            return

        if port.get_last_remote_value() == value:
            # An unchanged value still counts as a read, unless it was taken no later than the one already received
            last_time_ms = port.get_last_remote_value_time()
            if last_time_ms is not None and timestamp_ms <= last_time_ms:
                self.debug("ignoring value-change event of %s due to older same value", port)
                return

            self.debug("value of %s received again: %s", port, json_utils.dumps(value))
        else:
            self.debug(
                "value of %s changed remotely from %s to %s",
                port,
                json_utils.dumps(port.get_last_read_value()),
                json_utils.dumps(value),
            )

        port.push_remote_value(value, timestamp_ms)
        port.save_asap()

    async def _handle_port_update(self, *, timestamp_ms: int, **attrs: Attribute) -> None:
        local_id = f"{self._name}.{attrs.get('id')}"
        port = core_ports.get(local_id)
        if not port or not isinstance(port, SlavePort):
            raise exceptions.PortNotFound(self, local_id)

        provisioning_attrs = port.get_provisioning_attrs()

        for name, value in attrs.items():
            if name in ("tag", "expression"):
                continue

            if name in provisioning_attrs:
                self.debug("ignoring port-update attribute %s due to pending provisioning attribute", name)
                attrs[name] = provisioning_attrs[name]  # the cache holds the value to provision
                continue

            old_value = port.get_cached_attr(name)
            if old_value is not None and value != old_value:
                self.debug(
                    "%s.%s changed remotely: %s -> %s", port, name, json_utils.dumps(old_value), json_utils.dumps(value)
                )

                await port.handle_attr_change(name, value)

        if port.get_provisioning_value() is not None:
            self.debug("ignoring port-update value of %s due to pending provisioning value", port)
            attrs.pop("value", None)

        port.update_cached_attrs(attrs, timestamp_ms)
        await port.update_enabled()

        port.save_asap()
        await port.trigger_update()

    async def _handle_port_add(self, **attrs: Attribute) -> None:
        local_id = f"{self._name}.{attrs.get('id')}"
        self.debug("port %s added remotely", local_id)

        await self._add_port(attrs)

    async def _handle_port_remove(self, id: str, permanent: bool = False) -> None:
        local_id = f"{self._name}.{id}"
        port = core_ports.get(local_id)
        if not port or not isinstance(port, SlavePort):
            raise exceptions.PortNotFound(self, local_id)

        # Keep the master-side data of a port that may come back, e.g. one of a disabled peripheral, or one removed
        # by a slave that doesn't tell
        await port.remove(persisted_data=permanent)

    async def _handle_port_rename(self, id: str, new_id: str) -> None:
        local_id, new_local_id = f"{self._name}.{id}", f"{self._name}.{new_id}"
        port = core_ports.get(local_id)
        if not port and not await persist.get(SlavePort.PERSIST_COLLECTION, local_id):
            self.debug("ignoring rename of unknown port %s", local_id)
            return

        new_port = core_ports.get(new_local_id)
        if new_port and local_id in (await new_port.get_attr("old_ids") or []):
            # By now, another port may have the old id
            self.debug("ignoring rename of port %s, already found when fetching ports", local_id)
            return

        self.debug("port %s renamed remotely to %s", local_id, new_local_id)

        # The port may have been fetched under its new id already, as a new one without the data of the old one
        replaced_port = new_port or port
        replace_events = await PortReplaceEvents.remember([port] if port else [])
        for p in (port, new_port):
            if p:
                await p.remove(persisted_data=False, trigger_event=False)

        try:
            new_port_ids = {local_id: new_local_id}
            try:
                await core_ports.rename_ports(new_port_ids, SlavePort.PERSIST_COLLECTION)
                replace_events.set_new_ids(new_port_ids)
            except Exception:
                self.error("failed to rename port %s, adding it as a new one", local_id, exc_info=True)
            await replace_events.trigger_removed()

            if replaced_port:
                attrs = replaced_port.get_cached_attrs() | {"id": new_id}
                args = {"slave": self, "attrs": attrs}
                loaded_port = cast(SlavePort, await core_ports.load_one(SlavePort, args, trigger_add=False))
                loaded_port.take_over(replaced_port)
                await replace_events.trigger_loaded(loaded_port)
        finally:
            await replace_events.trigger_not_loaded()

    async def _handle_missed_port_renames(self, ports: list[Attributes]) -> None:
        """Look for renamed ports among those fetched from the slave. The ports whose ids aren't known may have a known
        one among their old ids."""

        old_ids = {attrs["id"]: attrs.get("old_ids") or [] for attrs in ports}
        known_ids = {port.get_remote_id() for port in self._get_local_ports()}
        if not any(old_ids[id_] for id_ in old_ids.keys() - known_ids):
            return

        saved_ids = await core_ports.get_unloaded_ids(self._name, SlavePort.PERSIST_COLLECTION)
        known_ids |= {id_[len(self._name) + 1 :] for id_ in saved_ids}

        # New ids don't become known, so that each port is renamed once at most
        unknown_ids = [id_ for id_ in old_ids if id_ not in known_ids]
        while unknown_ids:
            new_id = unknown_ids.pop(0)
            old_id = next((id_ for id_ in reversed(old_ids[new_id]) if id_ in known_ids), None)
            if old_id is None:
                continue

            try:
                await self._handle_port_rename(old_id, new_id)
            except Exception as e:
                self.error("failed to rename port %s to %s: %s", old_id, new_id, e, exc_info=True)

            known_ids.remove(old_id)
            if old_id in old_ids:  # another port has it now
                unknown_ids.append(old_id)

    async def _handle_device_update(self, **attrs: Attribute) -> None:
        self._keep_provisioning_attrs(attrs)
        await self.update_cached_attrs(attrs)
        await self.trigger_update()
        await self.save()

    async def _handle_full_update(self) -> None:
        await self.fetch_and_update_device()
        await self.fetch_and_update_ports()
        await self.trigger_update()
        await self.save()

    async def _handle_offline(self) -> None:
        self.debug("device is offline")

        await self.trigger_update()

        # If device went offline due to being reset, mark the resetting flag accordingly
        if self._resetting is None:
            self.debug("device went offline due to being reset")
            self._resetting = True

        # Trigger a port-update so that online attribute is pushed to consumers
        for port in self._get_local_ports():
            if port.is_enabled():
                port.invalidate_attrs()
                await port.trigger_update()

    async def _handle_online(self) -> None:
        self.debug("device is online")

        # If device came online after to being reset, mark the resetting flag accordingly
        if self._resetting is True:
            self.debug("device came online after being reset")
            self._resetting = False

        # Now that the device is back online, we can apply any pending provisioning data
        await self.apply_provisioning()

        if not self._poll_interval:
            # Synchronize device attributes as well as ports, but only if polling is disabled (since it does the same
            # thing itself)

            try:
                await self.fetch_and_update_device()
                await self.fetch_and_update_ports()
            except Exception as e:
                self.error("failed to fetch device attributes and ports: %s", e, exc_info=True)

                self._online = False
                await self._handle_offline()

                return

        await self.trigger_update()

        # Trigger a port-update so that online attribute is pushed to consumers. Without polling,
        # fetch_and_update_ports() above already sent a port-add or port-update for each port.
        if self._poll_interval:
            for port in self._get_local_ports():
                if port.is_enabled():
                    port.invalidate_attrs()
                    await port.trigger_update()

        if not self._ready:
            self.debug("device is ready")
            self._ready = True

        await self.save()

    def get_provisioning_attrs(self) -> Attributes:
        provisioning = {}
        for name in self._provisioning_attrs:
            value = self._cached_attrs.get(name)
            if value is not None:
                provisioning[name] = value

        return provisioning

    def _keep_provisioning_attrs(self, attrs: Attributes) -> None:
        """Put the cached values that wait to be provisioned back into `attrs`, over the remote ones."""

        for name, value in self.get_provisioning_attrs().items():
            if name in attrs:
                self.debug("ignoring remote attribute %s due to pending provisioning attribute", name)
                attrs[name] = value

    def clear_provisioning_attrs(self) -> None:
        self._provisioning_attrs = set()

    async def apply_provisioning(self) -> None:
        provisioned = False

        has_webhooks = "webhooks" in self._cached_attrs.get("flags", [])
        has_reverse = "reverse" in self._cached_attrs.get("flags", [])

        # Device attributes provisioning
        attrs = self.get_provisioning_attrs()
        if attrs:
            self.debug("provisioning device attributes: %s", ", ".join(attrs.keys()))

            try:
                await self.api_call("PATCH", "/device", attrs, timeout=settings.slaves.long_timeout)
            except Exception as e:
                self.error("failed to provision device attributes: %s", e)

            self.clear_provisioning_attrs()

            provisioned = True

        # Webhooks params provisioning
        webhooks_provisioned = False
        if self._cached_webhooks and self._provisioning_webhooks:
            self.debug("provisioning webhooks params")

            try:
                await self.api_call("PUT", "/webhooks", self._cached_webhooks)
            except Exception as e:
                self.error("failed to provision webhooks params: %s", e)

            self._provisioning_webhooks = False

            provisioned = True
            webhooks_provisioned = True

        # Reverse params provisioning
        reverse_provisioned = False
        if self._cached_reverse and self._provisioning_reverse:
            self.debug("provisioning reverse params")

            try:
                await self.api_call("PUT", "/reverse", self._cached_reverse)
            except Exception as e:
                self.error("failed to provision reverse params: %s", e)

            self._provisioning_reverse = False

            provisioned = True
            reverse_provisioned = True

        # If we had some provisioning to do, we need to save the new device state (with cleared provisioning)
        if provisioned:
            await self.save()

        # Ports provisioning
        for port in self._get_local_ports():
            assert isinstance(port, SlavePort)

            provisioned = False

            # Port attributes provisioning
            attrs = port.get_provisioning_attrs()
            if attrs:
                self.debug("provisioning %s attributes: %s", port, ", ".join(attrs.keys()))

                try:
                    await self.api_call(
                        "PATCH", f"/ports/{port.get_remote_id()}", attrs, timeout=settings.slaves.long_timeout
                    )
                except Exception as e:
                    self.error("failed to provision %s attributes: %s", port, e)

                provisioned = True

            # Port values provisioning
            value = port.get_provisioning_value()
            if value is not None:
                self.debug("provisioning %s value", port)

                try:
                    await self.api_call(
                        "PATCH", f"/ports/{port.get_remote_id()}/value", timeout=settings.slaves.long_timeout
                    )
                except Exception as e:
                    self.error("failed to provision %s value: %s", port, e)

                provisioned = True

            port.clear_provisioning()

            # If we had some provisioning to do, we need to save the new port state (with cleared provisioning)
            if provisioned:
                await port.save()

        # If no webhooks params marked for provisioning, query the current params from device
        webhooks_queried = False
        if not webhooks_provisioned and has_webhooks:
            self.debug("querying current webhooks params")

            try:
                self._cached_webhooks = await self.api_call("GET", "/webhooks")
                webhooks_queried = True
            except Exception as e:
                self.error("failed to query current webhooks params: %s", e)

        # If no reverse params marked for provisioning, query the current params from device
        reverse_queried = False
        if not reverse_provisioned and has_reverse:
            self.debug("querying current reverse params")

            try:
                self._cached_reverse = await self.api_call("GET", "/reverse")
                reverse_queried = True
            except Exception as e:
                self.error("failed to query current reverse params: %s", e)

        if webhooks_queried or reverse_queried:
            await self.save()

    def schedule_provisioning_and_update(self, delay: float) -> None:
        if self._provisioning_timeout_task:
            self._provisioning_timeout_task.cancel()

        future = asyncio_utils.await_later(delay, self._provision_and_update())
        self._provisioning_timeout_task = asyncio.create_task(future)

    async def _provision_and_update(self) -> None:
        self.debug("starting provisioning & update procedure")
        self._provisioning_timeout_task = None

        await self.apply_provisioning()
        await self.fetch_and_update_device()
        await self.fetch_and_update_ports()

    async def intercept_request(
        self, method: str, path: str, params: Any, request: core_api.APIRequest
    ) -> tuple[bool, Any]:
        if not self._online:
            # Intercept API calls to device attributes, webhooks and reverse parameters, for devices that are offline
            if method == "GET":
                if path == "/device":
                    # In theory, cached attributes should always be available, while device is online
                    if self._cached_attrs:
                        return True, self.get_cached_attrs()
                elif path == "/webhooks":
                    if self._cached_webhooks:
                        return True, self._cached_webhooks
                elif path == "/reverse":  # noqa: SIM102
                    if self._cached_reverse:
                        return True, self._cached_reverse
            elif method == "PATCH":
                if path == "/device":
                    for name, value in params.items():
                        self.debug("marking attribute %s for provisioning", name)
                        self._provisioning_attrs.add(name)
                        self._cached_attrs[name] = value

                    # Inform clients about the provisioning field change
                    await self.trigger_update()

                    await self.save()

                    return True, None
                elif path == "/webhooks":
                    self.debug("marking webhooks params for provisioning")
                    self._provisioning_webhooks = True
                    self._cached_webhooks.update(params)
                    await self.save()

                    return True, None
                elif path == "/reverse":
                    self.debug("marking reverse params for provisioning")
                    self._provisioning_reverse = True
                    self._cached_reverse.update(params)
                    await self.save()

                    return True, None
        else:  # device is online
            if method == "POST":  # noqa: SIM102
                if path == "/reset":
                    self.debug("device is resetting")
                    self._resetting = None

        # By default, requests are not intercepted
        return False, None

    async def intercept_response(self, method: str, path: str, request_body: Any, response_body: Any) -> None:
        path = path.split("?", 1)[0].removesuffix("/")

        if path == "/device":
            if method == "PATCH":
                # Intercept this API call to detect admin password changes
                new_admin_password = (request_body or {}).get("admin_password")
                if new_admin_password is not None:
                    self.debug("updating admin password")
                    self.set_admin_password(new_admin_password)
                    await self.save()

                # Detect local name changes
                new_name = request_body and request_body.get("name")
                if new_name and new_name != self._name:
                    try:
                        await self.update_cached_attrs({"name": new_name}, partial=True)
                    except exceptions.DeviceRenamed:
                        pass
            elif method == "GET":
                # Intercept this API call so that we can update locally cached attributes whose values change often and
                # therefore do not trigger a device-update event
                attrs = {n: response_body[n] for n in _NO_EVENT_DEVICE_ATTRS if n in response_body}
                await self.update_cached_attrs(attrs, partial=True)
        elif path == "/firmware":
            if method == "PATCH" and not self._fwupdate_poll_task:
                # When performing firmware update, take device offline and stop listening/polling mechanisms

                self.debug("firmware update process active")
                await self.disable()
                await self.trigger_update()
                self._start_fwupdate_polling()
            elif method == "GET" and self._fwupdate_poll_task:
                if response_body.get("status") == "idle":  # firmware update process not running
                    self.debug("firmware update process ended")
                    await self.enable()
                    self._stop_fwupdate_polling()
        elif path == "/reset":  # noqa: SIM102
            if method == "POST" and request_body.get("factory"):
                # When performing factory reset, disable device

                self.debug("device has been reset to factory defaults")
                await self.disable()
                await self.trigger_update()

    def intercept_error(self, error: Exception) -> Exception:
        if isinstance(error, core_responses.HTTPError):  # noqa: SIM102
            # Slave expression attribute is known as "device_expression" on Master; we must adapt the corresponding
            # error here by prepending a(nother) "device_"; the sample applies to history_* attributes.

            if error.code == "invalid-field":
                field = error.params.get("field", "")
                m = _INVALID_EXPRESSION_FIELD_RE.match(field) or _INVALID_HISTORY_FIELD_RE.match(field)
                if m:
                    params = error.params.copy()
                    params["field"] = "device_" + m.group(1)
                    return core_responses.HTTPError(error.status, error.code, **params)

        return error


def _is_retriable(error: Exception) -> bool:
    """Tell if a failed API call may be repeated: either it never reached the slave, or the slave asked for a repeat by
    answering `busy`."""

    if isinstance(error, _UNREACHED_ERRORS):
        return True

    return isinstance(error, core_responses.HTTPError) and error.status == 500 and error.code == "busy"


def get(name: str) -> Slave | None:
    return _slaves_by_name.get(name)


async def add(
    scheme: str,
    host: str,
    port: int,
    path: str,
    poll_interval: int = 0,
    listen_enabled: bool | None = None,
    admin_password: str | None = None,
    admin_password_hash: str | None = None,
    name: str | None = None,
    enabled: bool = True,
    provisioning: list[str] | None = None,
    attrs: Attributes | None = None,
    replace_events: PortReplaceEvents | None = None,
    old_name: str | None = None,
    **kwargs,
) -> Slave:
    slave = Slave(
        name=name,
        scheme=scheme,
        host=host,
        port=port,
        path=path,
        poll_interval=poll_interval,
        listen_enabled=listen_enabled,
        admin_password=admin_password,
        admin_password_hash=admin_password_hash,
        provisioning_attrs=provisioning,
        # TODO provisioning_webhooks, provisioning_reverse
        attrs=attrs,
        replace_events=replace_events,
    )

    slave.debug("starting add procedure")

    if enabled:
        await slave.fetch_and_update_device()

    name = slave.get_name()
    if not name:  # only a disabled one from a bad backup; without a name, nobody could use or remove it
        raise exceptions.InvalidDevice()

    # Check that we have required listen support
    if (listen_enabled is True) and "listen" not in slave.get_cached_attr("flags"):
        slave.error("no listen support")
        raise exceptions.NoListenSupport(name)

    # If no listen and no polling specified, attempt to automatically detect and enable supported method
    if (listen_enabled is None) and (poll_interval == 0):
        if "listen" in slave.get_cached_attr("flags"):
            slave.debug("listen support detected, auto-enabling listening")
            listen_enabled = True

        else:
            slave.debug("listen support not detected, auto-enabling polling")
            poll_interval = _DEFAULT_POLL_INTERVAL

    slave.check_name(name)
    port_prefixes.reserve(name, slave)
    _slaves_by_name[name] = slave

    if enabled:
        if listen_enabled:
            slave.enable_listen()
        elif poll_interval:
            slave.set_poll_interval(poll_interval)

        await slave.enable()

    await slave.trigger_add(old_name)
    await slave.save()

    if enabled and not listen_enabled and not poll_interval:
        # Device is permanently offline, but we must know its ports; this would otherwise be called by
        # Slave._handle_online()
        await slave.fetch_and_update_ports()

    return slave


async def remove(slave: Slave, ports_data: bool = True, trigger_event: bool = True) -> None:
    _slaves_by_name.pop(slave.get_name(), None)
    try:
        await slave.remove(ports_data, trigger_event)
    finally:
        port_prefixes.release(slave.get_name(), slave)


async def _handle_rename(slave: Slave, new_name: str, replace_events: PortReplaceEvents) -> None:
    old_slave = slave
    try:
        # Remove the slave. The data of its ports has already moved; if that failed, it must not be lost.
        await remove(slave, ports_data=False, trigger_event=False)

        # Add the slave back; if its name was used as hostname, update it accordingly

        scheme, host, port, path, poll_interval, listen_enabled, admin_password_hash = (
            slave.get_scheme(),
            slave.get_host(),
            slave.get_port(),
            slave.get_path(),
            slave.get_poll_interval(),
            slave.is_listen_enabled(),
            slave.get_admin_password_hash(),
        )

        if host == slave.get_name():
            slave.debug("updating hostname to follow device name")
            host = new_name
            attrs = slave.get_cached_attrs()

            if attrs.get("ip_address_current"):
                slave.debug("setting temporary DNS mapping from %s to %s", host, attrs["ip_address_current"])
                system_dns.set_custom_dns_mapping(host, attrs["ip_address_current"], timeout=_TEMP_RENAME_DNS_TIMEOUT)

        slave = await add(
            scheme,
            host,
            port,
            path,
            poll_interval=0,
            listen_enabled=False,
            admin_password_hash=admin_password_hash,
            replace_events=replace_events,
            old_name=slave.get_name(),
        )
    finally:
        # Consumers first learn about the new name, so they don't take the slave for a removed one
        await old_slave.trigger_remove()
        await replace_events.trigger_not_loaded()

    # Enabling polling/listening will be done after the reset

    if host == new_name:
        await slave.api_call("POST", "/reset", body={})
        await asyncio.sleep(5)  # allow a few seconds for the device to no longer be reachable

    slave.set_poll_interval(poll_interval)
    if listen_enabled:
        slave.enable_listen()

    if not slave.is_permanently_offline():
        await slave.wait_online(timeout=settings.slaves.long_timeout)


def get_all() -> ValuesView[Slave]:
    return _slaves_by_name.values()


def _slave_ready(slave: Slave) -> bool:
    return slave.is_enabled() and not slave.is_permanently_offline()


def ready() -> bool:
    # Allow 110% of slaves.timeout setting for all slaves to get ready; after that time has passed, slaves are as ready
    # as they can be
    if time.time() - _load_time > int(settings.slaves.timeout * 1.1):
        return True

    slaves = (s for s in _slaves_by_name.values() if s.is_enabled() and not s.is_permanently_offline())

    return all(s.is_ready() for s in slaves)


async def _replace_in_expressions(renames: Renames) -> None:
    await core_ports.replace_in_expressions(renames, SlavePort.PERSIST_COLLECTION)


async def load() -> None:
    """Load the slaves, without starting them. This reserves their names before any local port may use them."""

    core_references.add_handler(_replace_in_expressions)

    for entry in await persist.query("slaves"):
        try:
            entry["name"] = entry.pop("id")
        except KeyError:
            logger.error('skipping entry with missing "id" key in persisted data')
            continue

        try:
            slave = Slave(**entry)
            port_prefixes.reserve(slave.get_name(), slave)
        except Exception:
            logger.exception("failed to load slave %s", entry["name"])
            continue

        _loaded_slaves.append((slave, entry["enabled"]))


async def start() -> None:
    global _load_time

    _load_time = time.time()

    while _loaded_slaves:
        slave, enabled = _loaded_slaves.pop(0)
        _slaves_by_name[slave.get_name()] = slave

        if enabled:
            logger.debug("starting %s", slave)
            await slave.enable()
        else:
            logger.debug("%s is disabled", slave)

        await slave.trigger_add()


async def cleanup() -> None:
    tasks = [asyncio.create_task(slave.cleanup()) for slave in _slaves_by_name.values()]
    if tasks:
        await asyncio.wait(tasks)
