import json
import re

import pytest

from tornado.httpclient import AsyncHTTPClient, HTTPClientError
from tornado.httpserver import HTTPServer
from tornado.netutil import bind_sockets
from tornado.web import Application

from qtoggleserver.frontend import web


INDEX_HTML = (
    '<html><head><base href="/ui/"><title>qToggleServer</title>'
    '<script id="server-config" type="application/json">{}</script></head></html>'
)
MANIFEST = {"name": "qToggleServer", "short_name": "qToggleServer", "description": "", "display": "standalone"}


@pytest.fixture
def dist_dir(tmp_path, mocker):
    (tmp_path / "assets").mkdir()
    (tmp_path / "assets" / "app-abc123.js").write_text("console.log(1)")
    (tmp_path / "index.html").write_text(INDEX_HTML)
    (tmp_path / "favicon.svg").write_text("<svg/>")
    (tmp_path / "manifest.webmanifest").write_text(json.dumps(MANIFEST))
    mocker.patch.object(web, "DIST_DIR", tmp_path)
    mocker.patch.object(web, "is_discover_enabled", return_value=False)
    mocker.patch.object(web.history, "is_enabled", return_value=True)

    return tmp_path


@pytest.fixture
async def base_url(dist_dir):
    sockets = bind_sockets(0, "127.0.0.1")
    server = HTTPServer(Application(web.make_routing_table()))
    server.add_sockets(sockets)
    yield f"http://127.0.0.1:{sockets[0].getsockname()[1]}"
    server.stop()


async def fetch(url, **kwargs):
    return await AsyncHTTPClient().fetch(url, follow_redirects=False, raise_error=False, **kwargs)


def get_config(body: bytes) -> dict:
    match = re.search(rb'<script id="server-config" type="application/json">(.*?)</script>', body)
    return json.loads(match.group(1))


class TestUI:
    async def test_redirects_to_trailing_slash(self, base_url):
        response = await fetch(f"{base_url}/ui")
        assert response.code == 302
        assert response.headers["Location"] == "ui/"

    async def test_index_gets_server_config(self, base_url):
        response = await fetch(f"{base_url}/ui/")
        assert response.code == 200
        assert response.headers["Cache-Control"] == "no-cache"
        config = get_config(response.body)
        assert config["base_prefix"] == "/"
        assert config["history_enabled"] is True
        assert config["display_name"] == "qToggleServer"
        assert b'<base href="/ui/">' in response.body

    async def test_manifest_and_title_use_configured_names(self, base_url, mocker):
        mocker.patch.object(web.settings.frontend, "display_name", "Home <Hub>")
        mocker.patch.object(web.settings.frontend, "display_short_name", "Home")
        mocker.patch.object(web.settings.frontend, "description", "Lights and heating")

        response = await fetch(f"{base_url}/ui/manifest.webmanifest")
        assert response.code == 200
        assert response.headers["Content-Type"] == "application/manifest+json"
        assert response.headers["Cache-Control"] == "no-cache"
        manifest = json.loads(response.body)
        assert manifest["name"] == "Home <Hub>"
        assert manifest["short_name"] == "Home"
        assert manifest["description"] == "Lights and heating"
        assert manifest["display"] == "standalone"

        response = await fetch(f"{base_url}/ui/")
        assert b"<title>Home &lt;Hub&gt;</title>" in response.body

    async def test_client_routes_get_index(self, base_url):
        response = await fetch(f"{base_url}/ui/ports/some.port.id")
        assert response.code == 200
        assert b"server-config" in response.body

    async def test_assets_are_cached(self, base_url):
        response = await fetch(f"{base_url}/ui/assets/app-abc123.js")
        assert response.code == 200
        assert response.body == b"console.log(1)"
        assert "max-age=31536000" in response.headers["Cache-Control"]

    async def test_missing_asset_is_not_found(self, base_url):
        response = await fetch(f"{base_url}/ui/assets/missing.js")
        assert response.code == 404

    async def test_other_files_are_not_cached(self, base_url):
        response = await fetch(f"{base_url}/ui/favicon.svg")
        assert response.code == 200
        assert response.headers["Cache-Control"] == "no-cache"

    async def test_etag_follows_rebuilt_files(self, base_url, dist_dir):
        first = await fetch(f"{base_url}/ui/favicon.svg")
        (dist_dir / "favicon.svg").write_text("<svg>new</svg>")
        second = await fetch(f"{base_url}/ui/favicon.svg", headers={"If-None-Match": first.headers["Etag"]})
        assert second.code == 200
        assert second.body == b"<svg>new</svg>"
        assert second.headers["Etag"] != first.headers["Etag"]

    async def test_uses_proxy_prefix(self, base_url):
        response = await fetch(f"{base_url}/ui/", headers={"X-Forwarded-Path": "/proxy/sub"})
        assert get_config(response.body)["base_prefix"] == "/proxy/sub/"
        assert b'<base href="/proxy/sub/ui/">' in response.body

    async def test_rejects_unsafe_proxy_prefix(self, base_url):
        response = await fetch(f"{base_url}/ui/", headers={"X-Forwarded-Path": '/x"><script>'})
        assert get_config(response.body)["base_prefix"] == "/"
        assert b"<script>" not in response.body.replace(b'<script id="server-config"', b"")

    async def test_path_traversal_is_rejected(self, base_url):
        with pytest.raises(HTTPClientError):
            await AsyncHTTPClient().fetch(f"{base_url}/ui/assets/../../etc/passwd")

    async def test_files_outside_dist_are_not_revealed(self, base_url, dist_dir):
        (dist_dir.parent / "secret.txt").write_text("x")
        existing = await fetch(f"{base_url}/ui/..%2Fsecret.txt")
        missing = await fetch(f"{base_url}/ui/..%2Fmissing.txt")
        absolute = await fetch(f"{base_url}/ui//etc/passwd")
        assert existing.code == missing.code == absolute.code == 404

    async def test_nul_byte_is_not_found(self, base_url):
        response = await fetch(f"{base_url}/ui/a%00b")
        assert response.code == 404

    async def test_index_is_not_served_raw_through_assets(self, base_url):
        response = await fetch(f"{base_url}/ui/assets/%2e%2e/index.html")
        assert response.code == 200
        assert get_config(response.body)["base_prefix"] == "/"
        assert response.headers["Cache-Control"] == "no-cache"


class TestRedirects:
    async def test_root_goes_to_ui(self, base_url):
        response = await fetch(f"{base_url}/")
        assert response.code == 302
        assert response.headers["Location"] == "ui/"

    async def test_old_ui_is_not_handled(self, base_url):
        response = await fetch(f"{base_url}/frontend/")
        assert response.code == 404


class TestRoutingTable:
    def test_empty_when_not_built(self, tmp_path, mocker):
        mocker.patch.object(web, "DIST_DIR", tmp_path / "missing")
        assert web.make_routing_table() == []

    def test_root_comes_before_ui_paths(self, dist_dir):
        patterns = [spec.regex.pattern for spec in web.make_routing_table()]
        assert patterns[0] == "^/$"
