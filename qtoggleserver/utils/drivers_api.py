"""What the API calls for all kinds of configurable drivers share. It's apart from `drivers`, which `core.api` needs."""

import functools
import inspect

from collections.abc import Awaitable, Callable
from typing import Any

from qtoggleserver.core import api as core_api
from qtoggleserver.utils.drivers import (
    DriverLoadError,
    DriverManager,
    DriverProfileError,
    DuplicateDriverID,
    InvalidParamError,
    ReservedParamError,
)


def get_param_field(e: InvalidParamError) -> str:
    return f"params.{e.name}" if e.name else "params"


def to_api_error(e: Exception, duplicate_code: str) -> core_api.APIError:
    """Return the error to answer with when an instance of a driver can't be created."""

    if isinstance(e, DriverLoadError):
        return core_api.APIError(404, "no-such-driver")
    if isinstance(e, DuplicateDriverID):
        return core_api.APIError(400, duplicate_code)
    if isinstance(e, InvalidParamError):
        code = "missing-field" if e.reason == "missing" else "invalid-field"
        return core_api.APIError(400, code, field=get_param_field(e))
    if isinstance(e, DriverProfileError):
        return core_api.APIError(400, "invalid-field", field="profile_id")
    if isinstance(e, ReservedParamError) or (isinstance(e, TypeError) and "arguments" in str(e)):
        return core_api.APIError(400, "invalid-field", field="params")

    return core_api.APIError(400, "invalid-request", details=str(e))


def with_lock(manager: DriverManager | None = None) -> Callable[[Callable[..., Awaitable]], Callable[..., Awaitable]]:
    """Run an API call while holding the lock of a manager, since a change takes several steps. By default, it's the
    `manager` that the call gets as an argument."""

    def decorator(func: Callable[..., Awaitable]) -> Callable[..., Awaitable]:
        signature = inspect.signature(func)

        @functools.wraps(func)
        async def wrapper(*args, **kwargs) -> Any:
            async with (manager or signature.bind(*args, **kwargs).arguments["manager"]).lock:
                return await func(*args, **kwargs)

        return wrapper

    return decorator
