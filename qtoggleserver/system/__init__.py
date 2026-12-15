import logging
import os
import subprocess
import time

import psutil

from qtoggleserver.conf import settings

from . import battery, conf, date, dns, fwupdate, net, storage, temperature


__all__ = [
    "battery",
    "conf",
    "date",
    "dns",
    "fwupdate",
    "net",
    "storage",
    "temperature",
]


logger = logging.getLogger(__name__)


SETUP_MODE_CACHE_TIME = 5

_setup_mode_cache: tuple[float, bool] | None = None


def is_setup_mode() -> bool:
    # The command blocks the event loop and runs on page loads and 404s, so its answer is reused for a few seconds.
    global _setup_mode_cache

    if not settings.system.setup_mode_cmd:
        return False

    now = time.monotonic()
    if _setup_mode_cache and now - _setup_mode_cache[0] < SETUP_MODE_CACHE_TIME:
        return _setup_mode_cache[1]

    try:
        subprocess.check_call(settings.system.setup_mode_cmd, stderr=subprocess.STDOUT, shell=True)
        setup_mode = True
    except subprocess.CalledProcessError:
        setup_mode = False

    _setup_mode_cache = (now, setup_mode)
    return setup_mode


def reboot() -> None:
    logger.debug("rebooting")
    if not settings.debug:
        os.system(settings.system.reboot_cmd)


def uptime() -> int:
    with open("/proc/uptime") as f:
        line = f.readlines()[0]
        return int(float(line.split()[0]))


def get_cpu_usage() -> int:
    return int(psutil.cpu_percent())


def get_mem_usage() -> int:
    vm = psutil.virtual_memory()
    return int(100 * (1 - vm.available / vm.total))


async def init() -> None:
    logger.debug("initializing DNS")
    await dns.init()


async def cleanup() -> None:
    logger.debug("cleaning up DNS")
    await dns.cleanup()
