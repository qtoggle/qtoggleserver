import pytest

from qtoggleserver import persist
from qtoggleserver.core import api as core_api
from qtoggleserver.frontend.api import funcs as frontend_api_funcs
from qtoggleserver.frontend.events import FrontendSettingsUpdateEvent


SETTINGS = {"port_groups": {"alarm": {"display_name": "Home Alarm"}}}


@pytest.fixture
def mock_trigger(mocker):
    return mocker.patch("qtoggleserver.core.events.trigger")


def make_request(maker, method: str, path: str, access_level: int) -> core_api.APIRequest:
    return maker(method, path, session_id="s1", access_level=access_level)


class TestSettings:
    async def test_get_default(self, mock_api_request_maker, mock_persist_driver) -> None:
        request = make_request(mock_api_request_maker, "GET", "/frontend/settings", core_api.ACCESS_LEVEL_VIEWONLY)
        assert await frontend_api_funcs.get_settings(request) == {}

    async def test_put_then_get(self, mock_api_request_maker, mock_persist_driver, mock_trigger) -> None:
        request = make_request(mock_api_request_maker, "PUT", "/frontend/settings", core_api.ACCESS_LEVEL_ADMIN)
        await frontend_api_funcs.put_settings(request, SETTINGS)

        request = make_request(mock_api_request_maker, "GET", "/frontend/settings", core_api.ACCESS_LEVEL_VIEWONLY)
        assert await frontend_api_funcs.get_settings(request) == SETTINGS

    async def test_put_triggers_event(self, mock_api_request_maker, mock_persist_driver, mock_trigger) -> None:
        request = make_request(mock_api_request_maker, "PUT", "/frontend/settings", core_api.ACCESS_LEVEL_ADMIN)
        await frontend_api_funcs.put_settings(request, SETTINGS)

        event = mock_trigger.call_args.args[0]
        assert isinstance(event, FrontendSettingsUpdateEvent)
        assert await event.make_params() == {"settings": SETTINGS}
        assert event.request is request

    async def test_put_needs_admin(self, mock_api_request_maker, mock_persist_driver, mock_trigger) -> None:
        request = make_request(mock_api_request_maker, "PUT", "/frontend/settings", core_api.ACCESS_LEVEL_NORMAL)
        with pytest.raises(core_api.APIError, match="forbidden"):
            await frontend_api_funcs.put_settings(request, SETTINGS)

        assert await persist.get_value("frontend_settings") is None
        mock_trigger.assert_not_called()

    async def test_get_needs_viewonly(self, mock_api_request_maker, mock_persist_driver) -> None:
        request = make_request(mock_api_request_maker, "GET", "/frontend/settings", core_api.ACCESS_LEVEL_NONE)
        with pytest.raises(core_api.APIError, match="authentication-required|forbidden"):
            await frontend_api_funcs.get_settings(request)

    async def test_put_refuses_non_object(self, mock_api_request_maker, mock_persist_driver, mock_trigger) -> None:
        request = make_request(mock_api_request_maker, "PUT", "/frontend/settings", core_api.ACCESS_LEVEL_ADMIN)
        with pytest.raises(core_api.APIError, match="invalid-request"):
            await frontend_api_funcs.put_settings(request, ["x"])

    async def test_event_visible_to_viewonly(self) -> None:
        assert FrontendSettingsUpdateEvent.REQUIRED_ACCESS == core_api.ACCESS_LEVEL_VIEWONLY


class TestBackup:
    async def test_get_frontend_includes_settings(
        self, mock_api_request_maker, mock_persist_driver, mock_trigger
    ) -> None:
        await persist.set_value("frontend_settings", SETTINGS)

        request = make_request(mock_api_request_maker, "GET", "/frontend", core_api.ACCESS_LEVEL_ADMIN)
        assert (await frontend_api_funcs.get_frontend(request))["settings"] == SETTINGS

    async def test_put_frontend_restores_settings(
        self, mock_api_request_maker, mock_persist_driver, mock_trigger
    ) -> None:
        request = make_request(mock_api_request_maker, "PUT", "/frontend", core_api.ACCESS_LEVEL_ADMIN)
        await frontend_api_funcs.put_frontend(request, {"dashboard_panels": [], "settings": SETTINGS})

        assert await persist.get_value("frontend_settings") == SETTINGS
        events = [c.args[0] for c in mock_trigger.call_args_list]
        settings_events = [e for e in events if isinstance(e, FrontendSettingsUpdateEvent)]
        assert len(settings_events) == 1
        assert settings_events[0].request is None

    async def test_put_frontend_old_backup(self, mock_api_request_maker, mock_persist_driver, mock_trigger) -> None:
        await persist.set_value("frontend_settings", SETTINGS)

        request = make_request(mock_api_request_maker, "PUT", "/frontend", core_api.ACCESS_LEVEL_ADMIN)
        await frontend_api_funcs.put_frontend(request, {"dashboard_panels": []})

        assert await persist.get_value("frontend_settings") == {}
