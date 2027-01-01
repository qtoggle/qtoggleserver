import json
import os
import socket
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.request

from collections.abc import Callable
from pathlib import Path
from typing import Any

from qtoggleserver.core.api import auth as core_api_auth
from qtoggleserver.utils import json as json_utils


REPO_DIR = Path(__file__).parents[3]
DRIVER = "tests.integration.servers.driver.Switches"
START_TIMEOUT = 30
WAIT_TIMEOUT = 20


class Server:
    """A real server, in a process of its own, with its data in `dir_`. It can be stopped and started again."""

    def __init__(self, dir_: Path, name: str, config: str = "") -> None:
        with socket.socket() as s:
            s.bind(("127.0.0.1", 0))
            self.port: int = s.getsockname()[1]

        self.data_path: Path = dir_ / f"{name}.json"
        self._log_path: Path = dir_ / f"{name}.log"
        self._config_path: Path = dir_ / f"{name}.conf"
        # The server runs on a real machine, which it must never reboot
        self._config_path.write_text(f"""
            server = {{ addr = "127.0.0.1", port = {self.port} }}
            persist = {{ driver = "qtoggleserver.drivers.persist.JSONDriver", file_path = "{self.data_path}" }}
            system = {{ reboot_cmd = "true" }}
            slaves = {{ enabled = true, timeout = 5, keepalive = 2, retry_interval = 1, retry_count = 5 }}
            {config}
        """)
        self._process: subprocess.Popen | None = None
        self._events: list[dict[str, Any]] = []

    def start(self) -> None:
        with self._log_path.open("a") as log:
            self._process = subprocess.Popen(
                [sys.executable, "-m", "qtoggleserver.commands.server", "-c", str(self._config_path)],
                cwd=REPO_DIR,
                env=os.environ | {"PYTHONPATH": str(REPO_DIR)},
                stdout=log,
                stderr=subprocess.STDOUT,
            )

    def wait_started(self) -> None:
        deadline = time.time() + START_TIMEOUT
        while self._process.poll() is None and time.time() < deadline:
            try:
                self.call("GET", "/access")
                return
            except OSError:
                time.sleep(0.1)
        raise AssertionError(f"the server did not start:\n{self.get_log()}")

    def stop(self) -> None:
        if self._process:
            self._process.terminate()
            try:
                self._process.wait(10)
            except subprocess.TimeoutExpired:
                self._process.kill()
                self._process.wait()
            self._process = None

    def get_log(self) -> str:
        return self._log_path.read_text()

    def call(self, method: str, path: str, body: Any = None, headers: dict[str, str] | None = None) -> Any:
        """Return the answer, or the error that the server gives, as a dict with its `status`."""

        auth = core_api_auth.make_auth_header(
            core_api_auth.ORIGIN_CONSUMER, username="admin", password_hash=core_api_auth.EMPTY_PASSWORD_HASH
        )
        request = urllib.request.Request(
            f"http://127.0.0.1:{self.port}/api{path}",
            method=method,
            data=None if body is None else json.dumps(body).encode(),
            headers={"Content-Type": json_utils.JSON_CONTENT_TYPE, "Authorization": auth, **(headers or {})},
        )
        try:
            with urllib.request.urlopen(request, timeout=20) as response:
                return json.loads(response.read() or "null")
        except urllib.error.HTTPError as e:
            return {"status": e.code} | json.loads(e.read())

    def change(self, method: str, path: str, body: Any = None) -> Any:
        """Make a call that must succeed."""

        result = self.call(method, path, body)
        failed = isinstance(result, dict) and "status" in result and result.get("error")
        assert not failed, f"{method} {path}: {result}"

        return result

    def get_ports(self) -> dict[str, dict[str, Any]]:
        return {p["id"]: p for p in self.call("GET", "/ports")}

    def listen(self) -> None:
        """Gather the events from now on, until the server stops."""

        def run() -> None:
            while True:
                try:
                    events = self.call("GET", "/listen?timeout=1", headers={"Session-Id": "test"})
                except OSError:
                    return
                self._events.extend(events)

        threading.Thread(target=run, daemon=True).start()
        time.sleep(0.5)

    def get_port_events(self) -> list[tuple]:
        """Return the gathered events that tell about ports that come, go or are renamed."""

        return sorted(
            (e["type"], *(e["params"][n] for n in ("id", "new_id") if n in e["params"]))
            for e in list(self._events)
            if e["type"] in ("port-add", "port-remove", "port-rename")
        )


def wait_for(get: Callable[[], Any], expected: Any) -> None:
    deadline = time.time() + WAIT_TIMEOUT
    while (value := get()) != expected and time.time() < deadline:
        time.sleep(0.2)
    assert value == expected
