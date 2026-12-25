"""What the API calls for all kinds of configurable drivers share."""

from qtoggleserver.core import api as core_api
from qtoggleserver.utils.drivers import DriverLoadError, DuplicateDriverID, InvalidParamError, ReservedParamError


def to_api_error(e: Exception, duplicate_code: str) -> core_api.APIError:
    """Return the error to answer with when an instance of a driver can't be created."""

    if isinstance(e, DriverLoadError):
        return core_api.APIError(404, "no-such-driver")
    if isinstance(e, DuplicateDriverID):
        return core_api.APIError(400, duplicate_code)
    if isinstance(e, InvalidParamError):
        code = "missing-field" if e.reason == "missing" else "invalid-field"
        return core_api.APIError(400, code, field=f"params.{e.name}" if e.name else "params")
    if isinstance(e, ReservedParamError) or (isinstance(e, TypeError) and "arguments" in str(e)):
        return core_api.APIError(400, "invalid-field", field="params")

    return core_api.APIError(400, "invalid-request", details=str(e))
