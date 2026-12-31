import asyncio
import errno
import os

from collections.abc import Callable
from functools import wraps
from typing import TextIO

from qtoggleserver import peripherals
from qtoggleserver.core.typing import NullablePortValue, PortValue
from qtoggleserver.lib import gpio
from qtoggleserver.utils import json as json_utils


def _retry_after_open(func: Callable) -> Callable:
    @wraps(func)
    async def wrapper(self, *args, **kwargs):  # noqa: ANN001, ANN202
        try:
            return await func(self, *args, **kwargs)
        except OSError as e:
            # If for some reason the GPIO controller has been disconnected and reconnected in the meantime,
            # we get an `ENODEV` and we retry after opening it again.
            if e.errno == errno.ENODEV:
                self.error("GPIO device missing (controller disconnected?), retrying")
                await asyncio.sleep(1)
                self._open()
                return await func(self, *args, **kwargs)
            raise

    return wrapper


class GPIOPort(gpio.GPIOPort):
    BASE_PATH = "/sys/class/gpio"

    def __init__(self, **kwargs) -> None:
        self._val_file: TextIO | None = None
        self._dir_file: TextIO | None = None

        super().__init__(**kwargs)

    async def open(self) -> None:
        self._open()

    @_retry_after_open
    async def read_value(self) -> NullablePortValue:
        self._val_file.seek(0)
        return self._val_file.read(1) == "1"

    @_retry_after_open
    async def write_value(self, value: PortValue) -> None:
        self._val_file.seek(0)
        if value:
            value = "1"
        else:
            value = "0"

        self.debug('writing %s to "%s"', json_utils.dumps(value), self._val_file.name)
        self._val_file.write(value)
        self._val_file.flush()

    async def configure(self, output: bool) -> None:
        if output and self._initial_value is not None:
            text = "high" if self._initial_value else "low"  # both also make it an output
        elif output == await self.is_output():
            return  # making it an output again would reset its value
        else:
            text = "out" if output else "in"

        self.debug('writing "%s" to "%s"', text, self._dir_file.name)
        self._dir_file.seek(0)
        self._dir_file.write(text)
        self._dir_file.flush()

    @_retry_after_open
    async def is_output(self) -> bool:
        if not self._dir_file:
            return False

        self._dir_file.seek(0)
        return self._dir_file.read(3) == "out"

    def _open(self) -> None:
        self.debug("opening GPIO")
        try:
            (self._val_file, self._dir_file) = self._open_files()
        except Exception as e:
            self.error("opening GPIO failed: %s", e)
            raise

    def _open_files(self) -> tuple[TextIO, TextIO]:
        path = os.path.join(self.BASE_PATH, f"gpio{self._no}")

        if not os.path.exists(path):
            self.debug("exporting GPIO")
            with open(os.path.join(self.BASE_PATH, "export"), "w") as f:
                f.write(str(self._no))

        return open(os.path.join(path, "value"), "r+"), open(os.path.join(path, "direction"), "r+")


@peripherals.register_driver
class GPIO(gpio.GPIOPeripheral):
    DISPLAY_NAME = "GPIO"
    DESCRIPTION = "Uses the GPIOs of the system, through /sys/class/gpio."

    PORT_CLASS = GPIOPort
