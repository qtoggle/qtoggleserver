import pytest

from .server import Server


@pytest.fixture
def make_servers(tmp_path):
    """A function that starts a server for each name. Their logs are shown if the test fails."""

    servers = {}

    def make(*names: str, config: str = "") -> list[Server]:
        for name in names:
            servers[name] = Server(tmp_path, name, config)
            servers[name].start()
        for server in servers.values():
            server.wait_started()

        return list(servers.values())

    yield make

    for name, server in servers.items():
        server.stop()
        print(f"--- {name} server log ---\n{server.get_log()}")
