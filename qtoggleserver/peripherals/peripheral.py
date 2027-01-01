import abc
import asyncio
import functools
import logging

from collections.abc import Awaitable, Callable
from concurrent.futures import ThreadPoolExecutor
from typing import Any, Self, cast

from qtoggleserver.core import events as core_events
from qtoggleserver.core import ports as core_ports
from qtoggleserver.core.drivers import ID_PATTERN, DriverMixin
from qtoggleserver.core.typing import GenericJSONDict
from qtoggleserver.utils import asyncio as asyncio_utils
from qtoggleserver.utils import json as json_utils
from qtoggleserver.utils import logging as logging_utils
from qtoggleserver.utils.debounced import Debounced
from qtoggleserver.utils.ports import PortReplaceEvents

from .exceptions import NotOurPort


logger = logging.getLogger(__package__)


NAME_PATTERN = ID_PATTERN  # a named peripheral goes by its name


class Peripheral(DriverMixin, logging_utils.LoggableMixin, metaclass=abc.ABCMeta):
    ID_PREFIX = "peripheral"
    BASE_FIELDS = ("name", "display_name", "force_enabled")

    PORTS_UPDATE_DELAY = 0.5  # seconds; drivers may add hundreds of ports in a burst

    logger = logger

    def __init__(
        self,
        *,
        name: str | None = None,
        display_name: str = "",
        force_enabled: bool | None = None,
        **kwargs,
    ) -> None:
        DriverMixin.__init__(self)

        self._name: str | None = name
        self._display_name: str = display_name or ""
        self._force_enabled: bool | None = force_enabled

        self._ports_by_id: dict[str, PeripheralPort] = {}
        self._enabled: bool = False
        self._online: bool = False
        self._stopped: bool = False
        self._old_id: str | None = None
        # The thread itself only starts with the first call
        self._executor: ThreadPoolExecutor = ThreadPoolExecutor(max_workers=1, thread_name_prefix=self.get_id())
        self._port_update_task: asyncio.Task | None = None
        self._ports_update_debounced: Debounced = Debounced(self._trigger_ports_update, delay=self.PORTS_UPDATE_DELAY)

        logging_utils.LoggableMixin.__init__(self, self.get_id(), self.logger)

    def __str__(self) -> str:
        return f"peripheral {self.get_id()}"

    def get_id(self) -> str:
        return self._name or super().get_id()

    def get_name(self) -> str | None:
        return self._name

    def get_display_name(self) -> str:
        return self._display_name

    def get_pretty_name(self) -> str:
        # This one is used in templates
        return self._display_name or self.get_id()

    def set_display_name(self, display_name: str) -> None:
        self._display_name = display_name

    def get_force_enabled(self) -> bool | None:
        return self._force_enabled

    def set_force_enabled(self, force_enabled: bool | None) -> None:
        self._force_enabled = force_enabled

    def to_json(self, hide_sensitive: bool = True) -> GenericJSONDict:
        return super().to_json(hide_sensitive) | {
            "name": self.get_name(),
            "display_name": self.get_display_name(),
            "enabled": self.is_enabled(),
            "force_enabled": self.get_force_enabled(),
            "online": self.is_online(),
            "ports": [port.get_id() for port in self._ports_by_id.values()],
        }

    def to_persisted(self) -> GenericJSONDict:
        return super().to_persisted() | {
            "name": self.get_name(),
            "display_name": self.get_display_name(),
            "force_enabled": self.get_force_enabled(),
        }

    async def get_port_args(self) -> list[dict[str, Any]]:
        port_args = await self.make_port_args()

        # Transform port classes to dicts with drivers
        transformed_port_args: list[dict[str, Any]] = [
            {"driver": pa} if isinstance(pa, type) else pa for pa in port_args
        ]

        # Supply the peripheral argument
        for pa in transformed_port_args:
            pa.setdefault("peripheral", self)

        return transformed_port_args

    def take_over(self, old: Self) -> None:
        """Take what must outlive a change of params from the peripheral that this one replaces, before having ports."""

    # COMPAT: for config files of servers < 0.44
    @classmethod
    async def convert_config_ports(cls, entries: list[dict[str, Any]]) -> dict[str, Any]:
        """Return the params that replace the entries of the `ports` section of the config file that have this driver.
        Only drivers that used to be there implement this."""

        raise NotImplementedError()

    @abc.abstractmethod
    async def make_port_args(self) -> list[dict[str, Any] | type[PeripheralPort]]:
        raise NotImplementedError()

    async def init_ports(
        self,
        refuse_duplicates: bool = False,
        before_load: Callable[[], Awaitable[None]] | None = None,
        replace_events: PortReplaceEvents | None = None,
    ) -> None:
        """Load the ports. Those with an id that is taken are skipped, or raise `DuplicatePort` with
        `refuse_duplicates`; `before_load` is called after that check. `replace_events` sends the events, if given."""

        if self._force_enabled is False:
            if before_load:
                await before_load()
            self.debug("peripheral is explicitly disabled, skipping port initialization")
            await self.disable()
            return

        self._ports_by_id = {}
        port_args = await self.get_port_args()
        try:
            async for port in core_ports.load_iter(
                port_args,
                trigger_add=replace_events is None,
                refuse_duplicates=refuse_duplicates,
                before_load=before_load,
            ):
                port = cast(PeripheralPort, port)
                port_id = port.get_initial_id()
                self._ports_by_id[port_id] = port
                if replace_events:
                    await replace_events.trigger_loaded(port)
        except core_ports.PortLoadErrors as ple:
            for i, error in ple.errors.items():
                if refuse_duplicates and isinstance(error, core_ports.DuplicatePort):
                    raise error
                args = port_args[i]
                self.error(
                    "failed to load port from arguments: %s",
                    json_utils.dumps(args, extra_types=json_utils.ExtraTypes.STR),
                    exc_info=error,
                )

        # If no port has been loaded, there's no way for the user to enable the peripheral (via ports) so we have to
        # enable it manually, here.
        if not self._ports_by_id:
            await self.enable()

        await self._apply_force_enabled()

    async def cleanup_ports(self, persisted_data: bool, trigger_event: bool = True) -> None:
        tasks = [
            asyncio.create_task(port.remove(persisted_data=persisted_data, trigger_event=trigger_event))
            for port in self._ports_by_id.values()
            if not port.is_removed()
        ]
        if tasks:
            await asyncio.wait(tasks)

    async def add_port(self, port_args: dict[str, Any]) -> PeripheralPort:
        # Supply the peripheral argument
        port_args = port_args.copy()
        port_args.setdefault("peripheral", self)

        try:
            port = cast(PeripheralPort, (await core_ports.load([port_args]))[0])
        except core_ports.PortLoadErrors as ple:
            raise ple.errors[0]
        self._ports_by_id[port.get_initial_id()] = port
        self._ports_update_debounced.call()
        return port

    async def remove_port(self, port_id: str, persisted_data: bool = False) -> None:
        if self._name and port_id.startswith(f"{self._name}."):
            port_id = port_id[len(self._name) + 1 :]

        try:
            port = self._ports_by_id.pop(port_id)
        except KeyError:
            raise NotOurPort(f"Port {port_id} does not belong to {self}") from None

        self._ports_update_debounced.call()
        await port.remove(persisted_data=persisted_data)

    def get_ports(self) -> list[PeripheralPort]:
        return list(self._ports_by_id.values())

    def get_ports_by_id(self) -> dict[str, PeripheralPort]:
        return self._ports_by_id.copy()

    def get_port(self, port_id: str) -> PeripheralPort | None:
        return self._ports_by_id.get(port_id)

    def is_enabled(self) -> bool:
        return self._enabled

    async def enable(self) -> None:
        if self._enabled:
            return
        if self._force_enabled is False:
            return

        self._enabled = True
        await self.handle_enable()
        self.debug("peripheral enabled")

    async def disable(self) -> None:
        if not self._enabled:
            return
        if self._force_enabled is True:
            return

        self._enabled = False
        await self.handle_disable()
        self.debug("peripheral disabled")

    async def check_disabled(self, exclude_port: PeripheralPort | None = None) -> None:
        if not self._enabled:
            return
        if self._force_enabled is True:
            return

        for port in self._ports_by_id.values():
            if port.is_enabled() and port != exclude_port:
                break
        else:
            self.debug("all ports are disabled, disabling peripheral")
            await self.disable()
            await self.trigger_update()

    async def _apply_force_enabled(self) -> None:
        if self._force_enabled is True:
            await self.enable()
        elif self._force_enabled is False:
            await self.disable()

    def is_online(self) -> bool:
        return self._enabled and self._online

    def set_online(self, online: bool) -> None:
        if online and not self._online:
            self.debug("is online")
            self._online = online
            try:
                self.handle_online()
            except Exception:
                self.error("handle_online failed", exc_info=True)
            self.trigger_update_fire_and_forget()
            self.trigger_port_update_fire_and_forget()
        elif not online and self._online:
            self.debug("is offline")
            self._online = online
            try:
                self.handle_offline()
            except Exception:
                self.error("handle_offline failed", exc_info=True)
            self.trigger_update_fire_and_forget()
            self.trigger_port_update_fire_and_forget()

    def handle_offline(self) -> None:
        pass

    def handle_online(self) -> None:
        pass

    async def trigger_port_update(self) -> None:
        self._port_update_task = None
        for port in self._ports_by_id.values():
            port.invalidate_attrs()
            if port.is_enabled():
                await port.trigger_update()

    def trigger_port_update_fire_and_forget(self) -> None:
        if self._port_update_task:
            return  # already scheduled

        self._port_update_task = asyncio.create_task(self.trigger_port_update())

    def trigger_update_fire_and_forget(self) -> None:
        asyncio_utils.fire_and_forget(self.trigger_update())

    async def run_threaded(self, func: Callable, *args, **kwargs) -> Any:
        """Run blocking code in the thread of this peripheral, one call at a time."""

        loop = asyncio.get_running_loop()
        return await loop.run_in_executor(self._executor, functools.partial(func, *args, **kwargs))

    async def trigger_add(self) -> None:
        from .events import PeripheralAdd

        await core_events.trigger(PeripheralAdd(self))

    async def trigger_remove(self) -> None:
        from .events import PeripheralRemove

        await core_events.trigger(PeripheralRemove(self))

    def set_old_id(self, old_id: str | None) -> None:
        """Set the id to tell in update events while this peripheral takes the place of one with another id."""

        self._old_id = old_id

    async def trigger_update(self) -> None:
        if self._stopped:
            return

        from .events import PeripheralUpdate

        await core_events.trigger(PeripheralUpdate(self, old_id=self._old_id))

    async def _trigger_ports_update(self, *_) -> None:
        await self.trigger_update()

    async def stop_updates(self) -> None:
        """Send no more update events, since the peripheral is going away."""

        self._stopped = True
        await self._ports_update_debounced.stop()

    async def handle_enable(self) -> None:
        pass

    async def handle_disable(self) -> None:
        pass

    async def handle_init(self) -> None:
        pass

    async def handle_cleanup(self) -> None:
        if self._port_update_task:
            await self._port_update_task

        # This waits for the running call, so it must not be done in the event loop
        await asyncio.to_thread(self._executor.shutdown, cancel_futures=True)


# This needs to be imported here to avoid circular import issues
from .peripheralport import PeripheralPort
