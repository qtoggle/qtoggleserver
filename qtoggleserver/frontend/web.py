import datetime
import html
import json
import logging
import re

from pathlib import Path

from tornado.web import HTTPError, RequestHandler, StaticFileHandler, URLSpec

from qtoggleserver import version
from qtoggleserver.conf import settings
from qtoggleserver.core import history
from qtoggleserver.slaves.discover import is_enabled as is_discover_enabled


DIST_DIR = Path(__file__).parent / "ui" / "dist"
BASE_PREFIX_HEADER = "X-Forwarded-Path"
MANIFEST_FILE = "manifest.webmanifest"
ASSET_CACHE_TIME = 365 * 24 * 3600

_SAFE_PREFIX_RE = re.compile(r"^[A-Za-z0-9._~/-]*$")
_BASE_RE = re.compile(r'<base href="[^"]*">')
_TITLE_RE = re.compile(r"<title>[^<]*</title>")
_CONFIG_RE = re.compile(r'(<script id="server-config" type="application/json">).*?(</script>)', re.DOTALL)

logger = logging.getLogger(__name__)


def get_base_prefix(handler: RequestHandler) -> str:
    """Return the sub-path a reverse proxy serves us under, always starting and ending with `/`."""

    prefix = handler.request.headers.get(BASE_PREFIX_HEADER, "")
    # The value ends up in the page, so only plain path characters are accepted.
    if not _SAFE_PREFIX_RE.match(prefix):
        return "/"

    prefix = prefix.strip("/")
    return f"/{prefix}/" if prefix else "/"


def make_server_config(base_prefix: str) -> dict:
    return {
        "version": version.VERSION,
        "display_name": settings.frontend.display_name,
        "debug": settings.frontend.debug,
        "base_prefix": base_prefix,
        "slaves_enabled": settings.slaves.enabled,
        "discover_enabled": is_discover_enabled(),
        "history_enabled": history.is_enabled(),
    }


class UIRedirectHandler(RequestHandler):
    def get(self) -> None:
        # Relative, so it works under any proxy sub-path.
        self.redirect("ui/")


class UIHandler(StaticFileHandler):
    """Serve the built UI; paths that are not files get `index.html`, so client-side routes work on reload."""

    async def get(self, path: str, include_body: bool = True) -> None:
        # Normalize first, so `..` or an absolute path can't reach, or reveal, files outside the dist dir.
        root = DIST_DIR.resolve()
        try:
            full = (root / path).resolve()
        except ValueError as e:  # A NUL byte in the path
            raise HTTPError(404) from e
        if not full.is_relative_to(root):
            raise HTTPError(404)

        path = full.relative_to(root).as_posix()
        if path == MANIFEST_FILE:
            self.serve_manifest(include_body)
            return
        if path.startswith("assets/") or (path != "index.html" and full.is_file()):
            await super().get(path, include_body)
            return

        self.serve_index(include_body)

    def serve_index(self, include_body: bool) -> None:
        try:
            content = (DIST_DIR / "index.html").read_text()
        except OSError as e:
            raise HTTPError(404) from e

        base_prefix = get_base_prefix(self)
        config_json = json.dumps(make_server_config(base_prefix)).replace("<", "\\u003c")
        content = _BASE_RE.sub(f'<base href="{html.escape(base_prefix)}ui/">', content, count=1)
        content = _CONFIG_RE.sub(lambda m: m.group(1) + config_json + m.group(2), content, count=1)
        # iOS may name a home screen icon after the title, before the app sets it.
        title = html.escape(settings.frontend.display_name)
        content = _TITLE_RE.sub(lambda m: f"<title>{title}</title>", content, count=1)

        self.set_header("Content-Type", "text/html; charset=UTF-8")
        self.set_header("Cache-Control", "no-cache")
        if include_body:
            self.write(content)

    def serve_manifest(self, include_body: bool) -> None:
        try:
            manifest = json.loads((DIST_DIR / MANIFEST_FILE).read_text())
        except (OSError, ValueError) as e:
            raise HTTPError(404) from e

        manifest.update(
            name=settings.frontend.display_name,
            short_name=settings.frontend.display_short_name,
            description=settings.frontend.description,
        )
        self.set_header("Content-Type", "application/manifest+json")
        self.set_header("Cache-Control", "no-cache")
        if include_body:
            self.write(json.dumps(manifest))

    def compute_etag(self) -> str | None:
        # The generated index has no file path, so hash its body like a normal handler.
        if getattr(self, "absolute_path", None) is None:
            return RequestHandler.compute_etag(self)

        # Tornado caches file hashes until restart. Files outside assets/ (sw.js, the manifest) keep their names
        # across versions, so a stale hash would hide a rebuilt file, such as a new service worker.
        if not self.path.startswith("assets/"):
            return f'"{self.get_content_version(self.absolute_path)}"'

        return super().compute_etag()

    def get_cache_time(self, path: str, modified: datetime.datetime | None, mime_type: str) -> int:
        # Vite puts a content hash in every file name under assets/.
        return ASSET_CACHE_TIME if path.startswith("assets/") else 0

    def set_extra_headers(self, path: str) -> None:
        if not path.startswith("assets/"):
            self.set_header("Cache-Control", "no-cache")


def is_ui_served() -> bool:
    """Whether the server serves the UI at `/ui/`, as `make_routing_table()` decides."""

    return settings.frontend.enabled and DIST_DIR.is_dir()


def make_routing_table() -> list[URLSpec]:
    if not DIST_DIR.is_dir():
        logger.warning("new UI is not built, /ui/ is disabled")
        return []

    return [
        URLSpec(r"^/$", UIRedirectHandler),
        URLSpec(r"^/ui$", UIRedirectHandler),
        URLSpec(r"^/ui/(.*)$", UIHandler, {"path": str(DIST_DIR)}),
    ]
