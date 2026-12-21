import importlib.util
import json

from pathlib import Path


UI_DIR = Path(__file__).parents[4] / "qtoggleserver" / "frontend" / "ui"


def test_ui_server_attrdefs_up_to_date():
    """The UI test compares its standard attrdefs with this file, so it must follow the server's."""

    spec = importlib.util.spec_from_file_location("server_attrdefs", UI_DIR / "scripts" / "server-attrdefs.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)

    expected = json.loads(json.dumps(module.get_attrdefs()))
    actual = json.loads((UI_DIR / "src" / "attrdefs" / "server-std.json").read_text())
    assert actual == expected, "Run qtoggleserver/frontend/ui/scripts/server-attrdefs.py to refresh server-std.json"
