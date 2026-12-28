import logging

from tornado.web import HTTPError

from qtoggleserver import system
from qtoggleserver.conf import settings
from qtoggleserver.core.api.funcs import backup as backup_api_funcs
from qtoggleserver.core.api.funcs import device as device_api_funcs
from qtoggleserver.core.api.funcs import event_handlers as event_handlers_api_funcs
from qtoggleserver.core.api.funcs import firmware as firmware_api_funcs
from qtoggleserver.core.api.funcs import ports as ports_api_funcs
from qtoggleserver.core.api.funcs import reverse as reverse_api_funcs
from qtoggleserver.core.api.funcs import various as various_api_funcs
from qtoggleserver.core.api.funcs import webhooks as webhooks_api_funcs
from qtoggleserver.core.drivers import DriverManager
from qtoggleserver.driver_profiles.api import funcs as driver_profiles_api_funcs
from qtoggleserver.frontend import web as frontend_web
from qtoggleserver.frontend.api import funcs as frontend_api_funcs
from qtoggleserver.peripherals.api import funcs as peripherals_api_funcs
from qtoggleserver.slaves.api.funcs import devices as slaves_devices_api_funcs
from qtoggleserver.slaves.api.funcs import discovered as slaves_discovered_api_funcs
from qtoggleserver.system.api import funcs as system_api_funcs

from .base import APIHandler, BaseHandler, NoSuchFunction


logger = logging.getLogger(__name__)


class NoSuchFunctionHandler(BaseHandler):
    pass


class NotFoundHandler(BaseHandler):
    def get(self) -> None:
        # Only to a UI that is there, and never from a UI path: that would redirect to itself, over and over.
        if system.is_setup_mode() and frontend_web.is_ui_served() and not self.request.path.startswith("/ui/"):
            self.redirect(f"{frontend_web.get_base_prefix(self)}ui/settings")
        else:
            raise HTTPError(404)


class DeviceHandler(APIHandler):
    async def get(self) -> None:
        await self.call_api_func(device_api_funcs.get_device)

    async def put(self) -> None:
        await self.call_api_func(device_api_funcs.put_device, default_status=204)

    async def patch(self) -> None:
        await self.call_api_func(device_api_funcs.patch_device, default_status=204)


class ResetHandler(APIHandler):
    async def post(self) -> None:
        await self.call_api_func(various_api_funcs.post_reset, default_status=204)


class FirmwareHandler(APIHandler):
    async def get(self) -> None:
        await self.call_api_func(firmware_api_funcs.get_firmware)

    async def patch(self) -> None:
        await self.call_api_func(firmware_api_funcs.patch_firmware, default_status=204)


class BackupEndpointsHandler(APIHandler):
    async def get(self) -> None:
        await self.call_api_func(backup_api_funcs.get_backup_endpoints)


class AccessHandler(APIHandler):
    async def get(self) -> None:
        await self.call_api_func(various_api_funcs.get_access)


class SlaveDevicesHandler(APIHandler):
    async def get(self) -> None:
        await self.call_api_func(slaves_devices_api_funcs.get_slave_devices)

    async def put(self) -> None:
        await self.call_api_func(slaves_devices_api_funcs.put_slave_devices, default_status=204)

    async def post(self) -> None:
        await self.call_api_func(slaves_devices_api_funcs.post_slave_devices, default_status=201)


class SlaveDeviceHandler(APIHandler):
    async def patch(self, name: str) -> None:
        await self.call_api_func(slaves_devices_api_funcs.patch_slave_device, name=name, default_status=204)

    async def delete(self, name: str) -> None:
        await self.call_api_func(slaves_devices_api_funcs.delete_slave_device, name=name, default_status=204)


class SlaveDeviceEventsHandler(APIHandler):
    AUTH_ENABLED = False  # we'll take care of the authentication inside API call functions

    async def post(self, name: str) -> None:
        await self.call_api_func(slaves_devices_api_funcs.post_slave_device_events, name=name, default_status=204)


class SlaveDeviceForwardHandler(APIHandler):
    async def get(self, name: str, path: str) -> None:
        await self.call_api_func(slaves_devices_api_funcs.slave_device_forward, name=name, path=path)

    post = patch = put = delete = get


class DiscoveredHandler(APIHandler):
    async def get(self) -> None:
        await self.call_api_func(slaves_discovered_api_funcs.get_discovered)

    async def delete(self) -> None:
        await self.call_api_func(slaves_discovered_api_funcs.delete_discovered, default_status=204)


class DiscoveredDeviceHandler(APIHandler):
    async def patch(self, name: str) -> None:
        await self.call_api_func(slaves_discovered_api_funcs.patch_discovered_device, name=name)


class PortsHandler(APIHandler):
    async def get(self) -> None:
        await self.call_api_func(ports_api_funcs.get_ports)

    async def put(self) -> None:
        await self.call_api_func(ports_api_funcs.put_ports, default_status=204)

    async def post(self) -> None:
        if not settings.core.virtual_ports:
            raise NoSuchFunction()

        await self.call_api_func(ports_api_funcs.post_ports, default_status=201)


class PortHandler(APIHandler):
    async def get(self, port_id: str) -> None:
        await self.call_api_func(ports_api_funcs.get_port, port_id=port_id)

    async def delete(self, port_id: str) -> None:
        if not settings.core.virtual_ports:
            raise NoSuchFunction()

        await self.call_api_func(ports_api_funcs.delete_port, port_id=port_id, default_status=204)

    async def patch(self, port_id: str) -> None:
        await self.call_api_func(ports_api_funcs.patch_port, port_id=port_id, default_status=204)


class PortValueHandler(APIHandler):
    async def get(self, port_id: str) -> None:
        await self.call_api_func(ports_api_funcs.get_port_value, port_id=port_id)

    async def patch(self, port_id: str) -> None:
        await self.call_api_func(ports_api_funcs.patch_port_value, port_id=port_id, default_status=204)


class PortSequenceHandler(APIHandler):
    async def patch(self, port_id: str) -> None:
        await self.call_api_func(ports_api_funcs.patch_port_sequence, port_id=port_id, default_status=204)


class PortHistoryHandler(APIHandler):
    async def get(self, port_id: str) -> None:
        await self.call_api_func(ports_api_funcs.get_port_history, port_id=port_id)

    async def delete(self, port_id: str) -> None:
        await self.call_api_func(ports_api_funcs.delete_port_history, port_id=port_id, default_status=204)


class WebhooksHandler(APIHandler):
    async def get(self) -> None:
        await self.call_api_func(webhooks_api_funcs.get_webhooks)

    async def put(self) -> None:
        await self.call_api_func(webhooks_api_funcs.put_webhooks, default_status=204)


class ListenHandler(APIHandler):
    async def get(self) -> None:
        await self.call_api_func(various_api_funcs.get_listen)


class ReverseHandler(APIHandler):
    async def get(self) -> None:
        await self.call_api_func(reverse_api_funcs.get_reverse)

    async def put(self) -> None:
        await self.call_api_func(reverse_api_funcs.put_reverse, default_status=204)


class PeripheralsHandler(APIHandler):
    async def get(self) -> None:
        await self.call_api_func(peripherals_api_funcs.get_peripherals)

    async def put(self) -> None:
        await self.call_api_func(peripherals_api_funcs.put_peripherals, default_status=204)

    async def post(self) -> None:
        await self.call_api_func(peripherals_api_funcs.post_peripherals, default_status=201)


class PeripheralHandler(APIHandler):
    async def patch(self, peripheral_id: str) -> None:
        await self.call_api_func(peripherals_api_funcs.patch_peripheral, peripheral_id=peripheral_id)

    async def delete(self, peripheral_id: str) -> None:
        await self.call_api_func(
            peripherals_api_funcs.delete_peripheral, peripheral_id=peripheral_id, default_status=204
        )


class PeripheralDriversHandler(PeripheralHandler):
    """Lists the drivers. It extends `PeripheralHandler` because a peripheral may be named `drivers`, too."""

    async def get(self, peripheral_id: str) -> None:
        await self.call_api_func(peripherals_api_funcs.get_peripheral_drivers)


class EventHandlersHandler(APIHandler):
    async def get(self) -> None:
        await self.call_api_func(event_handlers_api_funcs.get_event_handlers)

    async def put(self) -> None:
        await self.call_api_func(event_handlers_api_funcs.put_event_handlers, default_status=204)

    async def post(self) -> None:
        await self.call_api_func(event_handlers_api_funcs.post_event_handlers, default_status=201)


class EventHandlerHandler(APIHandler):
    async def patch(self, handler_id: str) -> None:
        await self.call_api_func(event_handlers_api_funcs.patch_event_handler, handler_id=handler_id)

    async def delete(self, handler_id: str) -> None:
        await self.call_api_func(
            event_handlers_api_funcs.delete_event_handler, handler_id=handler_id, default_status=204
        )


class EventHandlerTestHandler(APIHandler):
    async def post(self, handler_id: str) -> None:
        await self.call_api_func(
            event_handlers_api_funcs.post_event_handler_test, handler_id=handler_id, default_status=204
        )


class EventHandlerDriversHandler(APIHandler):
    async def get(self) -> None:
        await self.call_api_func(event_handlers_api_funcs.get_event_handler_drivers)


class DriverProfilesHandler(APIHandler):
    def initialize(self, manager: DriverManager) -> None:
        self.manager: DriverManager = manager

    async def get(self) -> None:
        await self.call_api_func(driver_profiles_api_funcs.get_driver_profiles, manager=self.manager)

    async def put(self) -> None:
        await self.call_api_func(
            driver_profiles_api_funcs.put_driver_profiles, manager=self.manager, default_status=204
        )

    async def post(self) -> None:
        await self.call_api_func(
            driver_profiles_api_funcs.post_driver_profiles, manager=self.manager, default_status=201
        )


class DriverProfileHandler(APIHandler):
    def initialize(self, manager: DriverManager) -> None:
        self.manager: DriverManager = manager

    async def patch(self, profile_id: str) -> None:
        await self.call_api_func(
            driver_profiles_api_funcs.patch_driver_profile, manager=self.manager, profile_id=profile_id
        )

    async def delete(self, profile_id: str) -> None:
        await self.call_api_func(
            driver_profiles_api_funcs.delete_driver_profile,
            manager=self.manager,
            profile_id=profile_id,
            default_status=204,
        )


class DriverProfileMatchingInstancesHandler(APIHandler):
    def initialize(self, manager: DriverManager) -> None:
        self.manager: DriverManager = manager

    async def get(self, profile_id: str) -> None:
        await self.call_api_func(
            driver_profiles_api_funcs.get_matching_instances, manager=self.manager, profile_id=profile_id
        )

    async def post(self, profile_id: str) -> None:
        await self.call_api_func(
            driver_profiles_api_funcs.post_matching_instances,
            manager=self.manager,
            profile_id=profile_id,
            default_status=204,
        )


class DashboardPanelsHandler(APIHandler):
    async def get(self) -> None:
        await self.call_api_func(frontend_api_funcs.get_panels)

    async def put(self) -> None:
        await self.call_api_func(frontend_api_funcs.put_panels, default_status=204)


class PrefsHandler(APIHandler):
    async def get(self) -> None:
        await self.call_api_func(frontend_api_funcs.get_prefs)

    async def put(self) -> None:
        await self.call_api_func(frontend_api_funcs.put_prefs, default_status=204)


class FrontendSettingsHandler(APIHandler):
    async def get(self) -> None:
        await self.call_api_func(frontend_api_funcs.get_settings)

    async def put(self) -> None:
        await self.call_api_func(frontend_api_funcs.put_settings, default_status=204)


class FrontendHandler(APIHandler):
    async def get(self) -> None:
        await self.call_api_func(frontend_api_funcs.get_frontend)

    async def put(self) -> None:
        await self.call_api_func(frontend_api_funcs.put_frontend, default_status=204)


class SystemHandler(APIHandler):
    async def get(self) -> None:
        await self.call_api_func(system_api_funcs.get_system)

    async def put(self) -> None:
        await self.call_api_func(system_api_funcs.put_system, default_status=204)


class IntrospectHandler(APIHandler):
    async def post(self) -> None:
        await self.call_api_func(various_api_funcs.post_introspect)
