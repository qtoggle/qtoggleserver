import pytest

from tornado.httpclient import AsyncHTTPClient
from tornado.httpserver import HTTPServer
from tornado.netutil import bind_sockets
from tornado.web import Application

from qtoggleserver.web import handlers


@pytest.fixture
async def base_url():
    sockets = bind_sockets(0, "127.0.0.1")
    server = HTTPServer(Application(default_handler_class=handlers.NotFoundHandler))
    server.add_sockets(sockets)
    yield f"http://127.0.0.1:{sockets[0].getsockname()[1]}"
    server.stop()


async def fetch(url, **kwargs):
    return await AsyncHTTPClient().fetch(url, follow_redirects=False, raise_error=False, **kwargs)


@pytest.fixture(autouse=True)
def ui_served(mocker):
    return mocker.patch.object(handlers.frontend_web, "is_ui_served", return_value=True)


class TestNotFoundHandler:
    async def test_setup_mode_goes_to_settings(self, base_url, mocker):
        mocker.patch.object(handlers.system, "is_setup_mode", return_value=True)
        response = await fetch(f"{base_url}/anything")
        assert response.code == 302
        assert response.headers["Location"] == "/ui/settings"

    async def test_setup_mode_keeps_proxy_prefix(self, base_url, mocker):
        mocker.patch.object(handlers.system, "is_setup_mode", return_value=True)
        response = await fetch(f"{base_url}/anything", headers={"X-Forwarded-Path": "/proxy/sub"})
        assert response.headers["Location"] == "/proxy/sub/ui/settings"

    async def test_normal_mode_is_not_found(self, base_url, mocker):
        mocker.patch.object(handlers.system, "is_setup_mode", return_value=False)
        response = await fetch(f"{base_url}/anything")
        assert response.code == 404

    async def test_setup_mode_without_ui_is_not_found(self, base_url, mocker, ui_served):
        mocker.patch.object(handlers.system, "is_setup_mode", return_value=True)
        ui_served.return_value = False
        response = await fetch(f"{base_url}/ui/settings")
        assert response.code == 404

    async def test_setup_mode_does_not_redirect_ui_paths(self, base_url, mocker):
        mocker.patch.object(handlers.system, "is_setup_mode", return_value=True)
        response = await fetch(f"{base_url}/ui/settings")
        assert response.code == 404
