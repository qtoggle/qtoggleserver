import logging

from qtoggleserver.conf import settings
from qtoggleserver.core import api as core_api
from qtoggleserver.core.typing import GenericJSONList
from qtoggleserver.system import conf as system_conf


logger = logging.getLogger(__name__)


@core_api.api_call(core_api.ACCESS_LEVEL_ADMIN)
async def get_backup_endpoints(request: core_api.APIRequest) -> GenericJSONList:
    endpoints = [
        {"path": "/peripherals", "display_name": "Peripherals", "restore_method": "PUT", "order": 15},
        # The last one, so that restored handlers don't react to restoring the others
        {"path": "/event-handlers", "display_name": "Event Handlers", "restore_method": "PUT", "order": 50},
    ]

    if system_conf.can_write_conf_file():
        endpoints.append(
            {"path": "/system", "display_name": "System Configuration", "restore_method": "PUT", "order": 5}
        )

    if settings.frontend.enabled:
        endpoints.append(
            {"path": "/frontend", "display_name": "App Configuration", "restore_method": "PUT", "order": 45}
        )

    return endpoints
