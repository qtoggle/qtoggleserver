import abc
import asyncio
import logging
import time

from typing import cast

from qtoggleserver.core import main
from qtoggleserver.core.typing import AttributeDefinition, AttributeDefinitions, PortValue
from qtoggleserver.peripherals import Peripheral, PeripheralPort


READ_INTERVAL_ATTRDEF = {
    "display_name": "Read Interval",
    "description": "How often to read peripheral data (set to 0 to disable reading).",
    "type": "number",
    "modifiable": True,
    "integer": True,
}


class PolledPeripheral(Peripheral, metaclass=abc.ABCMeta):
    DEFAULT_POLL_INTERVAL = 1800
    DEFAULT_RETRY_COUNT = 0
    DEFAULT_RETRY_POLL_INTERVAL = 60
    POLL_AFTER_WRITE = False
    TRIGGER_UPDATE_AFTER_POLL = False

    PARAMS = {
        "retry_count": {
            "display_name": "Retry Count",
            "description": "How many times to retry a failed read before the peripheral goes offline.",
            "min": 0,
            "default": lambda cls: cls.DEFAULT_RETRY_COUNT,
            "group": "Polling",
            "order": 110,
        },
        "retry_poll_interval": {
            "display_name": "Retry Interval",
            "description": "How long to wait after a failed read. A shorter polling interval takes precedence.",
            "unit": "seconds",
            "min": 0,
            "default": lambda cls: cls.DEFAULT_RETRY_POLL_INTERVAL,
            "group": "Polling",
            "order": 120,
        },
    }

    logger = logging.getLogger(__name__)

    def __init__(self, *, retry_poll_interval: int = -1, retry_count: int = -1, **kwargs) -> None:
        self._polling: bool = False
        self._poll_stopped: bool = False
        self._poll_task: asyncio.Task | None = None
        self._poll_interval: int = self.DEFAULT_POLL_INTERVAL
        self._poll_wakeup: asyncio.Event = asyncio.Event()
        self._poll_error: Exception | None = None
        self._retry_poll_interval: int = (
            retry_poll_interval if retry_poll_interval >= 0 else self.DEFAULT_RETRY_POLL_INTERVAL
        )
        self._retry_count: int = retry_count if retry_count >= 0 else self.DEFAULT_RETRY_COUNT
        self._retry_counter: int = 0
        self._last_poll_time: int | None = None

        super().__init__(**kwargs)

    async def _poll_loop(self) -> None:
        self.debug("polling started")
        self._polling = True
        self._retry_counter = 0

        while self._polling:
            try:
                if self._poll_interval == 0:
                    await asyncio.sleep(1)
                    continue
                if not main.loop:
                    # Skip polling during startup, while `main.loop` isn't initialized yet
                    await asyncio.sleep(1)
                    continue

                try:
                    await self.run_poll()
                except asyncio.CancelledError:
                    raise
                except Exception as e:
                    retry_poll_interval = min(self._retry_poll_interval, self._poll_interval)
                    self.error(
                        "polling failed (retrying in %s seconds, %s/%s): %s",
                        retry_poll_interval,
                        self._retry_counter + 1,
                        self._retry_count,
                        e,
                        exc_info=True,
                    )
                    self._poll_error = e
                    self._retry_counter += 1
                    if self._retry_counter > self._retry_count:
                        self.set_online(False)
                    await asyncio.sleep(retry_poll_interval)
                    continue

                # Clear poll error, as the poll call has been successful
                self._poll_error = None
                self._retry_counter = 0
                self.set_online(True)

                if self.TRIGGER_UPDATE_AFTER_POLL:
                    self.trigger_port_update_fire_and_forget()

                # Sleep until next poll interval, but wake up immediately if interval changes or polling stops
                self._poll_wakeup.clear()
                try:
                    await asyncio.wait_for(self._poll_wakeup.wait(), timeout=self._poll_interval)
                except TimeoutError:
                    pass
            except asyncio.CancelledError:
                self.debug("polling task cancelled")
                break

        self._poll_task = None
        self.debug("polling stopped")

    def set_poll_interval(self, interval: int) -> None:
        self._poll_interval = interval
        self._poll_wakeup.set()  # wake up any ongoing sleep so it restarts with the new interval
        self.trigger_port_update_fire_and_forget(save=True)

    def get_poll_interval(self) -> int:
        return self._poll_interval

    def get_poll_error(self) -> Exception:
        return self._poll_error

    def has_poll_error(self) -> bool:
        return bool(self._poll_error)

    @abc.abstractmethod
    async def poll(self) -> None:
        raise NotImplementedError()

    async def run_poll(self) -> None:
        """Call `poll()` and, if it succeeds, record when it started. Polled values are at least that recent."""

        started = int(time.time() * 1000)
        await self.poll()
        self._last_poll_time = started

    def get_last_poll_time(self) -> int | None:
        """Return when the latest successful poll started, in milliseconds."""

        return self._last_poll_time

    async def handle_enable(self) -> None:
        self._poll_task = asyncio.create_task(self._poll_loop())

    async def handle_disable(self) -> None:
        if self._poll_task:
            self._polling = False  # will stop poll loop
            self._poll_wakeup.set()  # wake up any ongoing sleep so it exits asap
            self._poll_task.cancel()
            try:
                await self._poll_task
            except asyncio.CancelledError:
                pass

        self._poll_error = None
        self._retry_counter = 0

    async def handle_cleanup(self) -> None:
        # Stop polling first, as it may need the thread that the base class stops
        if self._poll_task and not self._poll_task.done():
            self._polling = False
            self._poll_wakeup.set()  # wake up any ongoing sleep so it exits asap
            self._poll_task.cancel()
            try:
                await self._poll_task
            except asyncio.CancelledError:
                pass

        await super().handle_cleanup()


class PolledPort(PeripheralPort, metaclass=abc.ABCMeta):
    # Set these to None to disable read interval attribute
    READ_INTERVAL_MIN = 0
    READ_INTERVAL_MAX = 86400
    READ_INTERVAL_STEP = 1
    READ_INTERVAL_MULTIPLIER = 1
    READ_INTERVAL_UNIT = None

    def __init__(self, **kwargs) -> None:
        super().__init__(**kwargs)

    async def get_additional_attrdefs(self) -> AttributeDefinitions:
        attrdefs: AttributeDefinitions = self.ADDITIONAL_ATTRDEFS.copy()
        if self.READ_INTERVAL_MIN is not None:
            attrdef: AttributeDefinition = READ_INTERVAL_ATTRDEF.copy()

            unit = self.READ_INTERVAL_UNIT
            if unit is None:
                if self.READ_INTERVAL_MULTIPLIER == 3600:
                    unit = "hours"
                elif self.READ_INTERVAL_MULTIPLIER == 60:
                    unit = "minutes"
                else:
                    unit = "seconds"

            attrdef.update(
                unit=unit,
                step=self.READ_INTERVAL_STEP,
                min=self.READ_INTERVAL_MIN,
                max=self.READ_INTERVAL_MAX,
            )

            attrdefs["read_interval"] = attrdef

        return attrdefs

    async def attr_set_read_interval(self, interval: int) -> None:
        peripheral = cast(PolledPeripheral, self.get_peripheral())
        peripheral.set_poll_interval(int(interval) * self.READ_INTERVAL_MULTIPLIER)

    async def attr_get_read_interval(self) -> int:
        peripheral = cast(PolledPeripheral, self.get_peripheral())
        return peripheral.get_poll_interval() // self.READ_INTERVAL_MULTIPLIER

    def get_peripheral(self) -> PolledPeripheral:
        return cast(PolledPeripheral, super().get_peripheral())

    def get_read_value_time(self) -> int | None:
        # Values come from the latest poll, which may predate a write that has completed since
        return self.get_peripheral().get_last_poll_time()

    async def _write_value_safe(self, value: PortValue, transformed_value: PortValue) -> None:
        await super()._write_value_safe(value, transformed_value)

        # Poll values immediately after writing, if peripheral requires it
        peripheral = self.get_peripheral()
        if peripheral.POLL_AFTER_WRITE:
            await peripheral.run_poll()
            if peripheral.TRIGGER_UPDATE_AFTER_POLL:
                peripheral.trigger_port_update_fire_and_forget()
