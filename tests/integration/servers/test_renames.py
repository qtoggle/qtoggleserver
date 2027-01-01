"""Renames ports in all ways on real servers, and checks that whatever belongs or refers to them follows."""

import json

import pytest

from .server import DRIVER, wait_for


def add_switches(server, name, *port_ids):
    server.change("POST", "/peripherals", {"driver": DRIVER, "name": name, "params": {"port_ids": list(port_ids)}})
    for id_ in port_ids:
        server.change("PATCH", f"/ports/{name}.{id_}", {"enabled": True})


def rename_peripheral(server, name, new_name):
    p = next(p for p in server.call("GET", "/peripherals") if p["name"] == name)
    server.change("PATCH", f"/peripherals/{name}", {"driver": p["driver"], "name": new_name, "params": p["params"]})


def add_watcher(server, port_id):
    """Add a virtual port that is on as long as the other port is available."""

    server.change("POST", "/ports", {"id": "watcher", "type": "boolean"})
    server.change("PATCH", "/ports/watcher", {"enabled": True, "expression": f"AVAILABLE(${port_id})"})
    wait_for(lambda: get_watcher(server), (f"AVAILABLE(${port_id})", True))


def get_watcher(server):
    port = server.get_ports()["watcher"]

    return port["expression"], port["value"]


def get_tags(server, prefix=""):
    return {id_: p["tag"] for id_, p in server.get_ports().items() if id_.startswith(prefix) and id_ != "watcher"}


def test_peripheral(make_servers):
    [server] = make_servers("main")
    add_switches(server, "pump", "relay", "led")
    server.change("PATCH", "/ports/pump.relay", {"tag": "t", "display_name": "Pump"})
    add_watcher(server, "pump.relay")
    panels = [{"type": "panel", "name": "Home", "widgets": [{"type": "on-off", "config": {"portId": "pump.relay"}}]}]
    server.change("PUT", "/frontend/dashboard/panels", panels)
    server.change("PUT", "/frontend/settings", {"port_groups": {"pump": {"display_name": "The pump"}}})
    handler = {
        "driver": "qtoggleserver.drivers.events.dummy.DummyEventHandler",
        "params": {"filter": {"port": {"id": ["pump.relay", "other"]}, "peripheral": {"id": "pump"}}},
    }
    handler_id = server.change("POST", "/event-handlers", handler)["id"]
    server.listen()

    rename_peripheral(server, "pump", "garden.pump")

    def check():
        ports = server.get_ports()
        assert set(ports) == {"garden.pump.relay", "garden.pump.led", "watcher"}
        port = ports["garden.pump.relay"]
        assert (port["tag"], port["display_name"], port["enabled"], port["value"]) == ("t", "Pump", True, True)
        assert port["old_ids"] == ["pump.relay"]
        panels = server.call("GET", "/frontend/dashboard/panels")
        assert panels[0]["widgets"][0]["config"]["portId"] == "garden.pump.relay"
        groups = server.call("GET", "/frontend/settings")["port_groups"]
        assert groups == {"garden.pump": {"display_name": "The pump"}}
        handlers = {h["id"]: h["params"] for h in server.call("GET", "/event-handlers")}
        filter_ = {"port": {"id": ["garden.pump.relay", "other"]}, "peripheral": {"id": "garden.pump"}}
        assert handlers[handler_id]["filter"] == filter_

    wait_for(lambda: get_watcher(server), ("AVAILABLE($garden.pump.relay)", True))
    wait_for(lambda: server.get_ports()["garden.pump.relay"]["value"], True)
    check()
    renames = [("port-rename", f"pump.{i}", f"garden.pump.{i}") for i in ("led", "relay")]
    wait_for(server.get_port_events, renames)

    server.stop()
    server.start()
    server.wait_started()
    wait_for(lambda: get_watcher(server), ("AVAILABLE($garden.pump.relay)", True))
    wait_for(lambda: server.get_ports()["garden.pump.relay"]["value"], True)
    check()


def test_old_ids_end_with_the_port(make_servers):
    """Ports that are restored from a backup, or removed and added again, start without old ids."""

    [server] = make_servers("main")
    add_switches(server, "a", "x")
    rename_peripheral(server, "a", "b")
    backup = list(server.get_ports().values())
    assert backup[0]["old_ids"] == ["a.x"]

    server.change("PUT", "/ports", backup)
    assert "old_ids" not in server.get_ports()["b.x"]
    assert server.get_ports()["b.x"]["enabled"] is True

    rename_peripheral(server, "b", "c")
    assert server.get_ports()["c.x"]["old_ids"] == ["b.x"]
    server.change("DELETE", "/peripherals/c")
    add_switches(server, "c", "x")
    assert "old_ids" not in server.get_ports()["c.x"]


LISTEN = {"listen_enabled": True}
POLL = {"poll_interval": 1}


@pytest.fixture(params=[LISTEN, POLL], ids=["listen", "poll"])
def servers(request, make_servers):
    """A master and its slave `hub`, whose ports have tags on the master."""

    master, slave = make_servers("master", "slave")
    slave.change("PATCH", "/device", {"name": "hub"})
    add_switches(slave, "a", "x")
    add_switches(slave, "b", "x")
    address = {"scheme": "http", "host": "127.0.0.1", "port": slave.port, "path": "/api", "admin_password": ""}
    master.change("POST", "/devices", address | request.param)
    wait_for(lambda: set(get_tags(master)), {"hub.a.x", "hub.b.x"})
    for id_ in "ab":
        master.change("PATCH", f"/ports/hub.{id_}.x", {"tag": id_})
    add_watcher(master, "hub.a.x")
    master.listen()

    return master, slave


def test_port_of_slave(servers):
    master, slave = servers
    rename_peripheral(slave, "a", "pump")

    wait_for(lambda: get_tags(master), {"hub.pump.x": "a", "hub.b.x": "b"})
    wait_for(lambda: get_watcher(master), ("AVAILABLE($hub.pump.x)", True))
    wait_for(lambda: master.get_ports()["hub.pump.x"]["old_ids"], ["hub.a.x"])
    wait_for(master.get_port_events, [("port-rename", "hub.a.x", "hub.pump.x")])

    # The port still works, in both directions
    master.change("PATCH", "/ports/hub.pump.x/value", False)
    wait_for(lambda: slave.get_ports()["pump.x"]["value"], False)
    slave.change("PATCH", "/ports/pump.x/value", True)
    wait_for(lambda: master.get_ports()["hub.pump.x"]["value"], True)


def test_port_of_slave_while_master_is_off(servers):
    """Should find the renames once the master is back, even if a port has the old id of another."""

    master, slave = servers
    master.stop()
    rename_peripheral(slave, "a", "pump")
    rename_peripheral(slave, "b", "a")
    master.start()
    master.wait_started()

    wait_for(lambda: get_tags(master), {"hub.pump.x": "a", "hub.a.x": "b"})
    wait_for(lambda: get_watcher(master), ("AVAILABLE($hub.pump.x)", True))


@pytest.mark.parametrize("servers", [LISTEN], ids=["listen"], indirect=True)
def test_port_of_slave_while_slave_restarts(servers):
    """A rename right after the slave has started may be one that the master gets no event about."""

    master, slave = servers
    slave.stop()
    slave.start()
    slave.wait_started()
    rename_peripheral(slave, "a", "pump")

    wait_for(lambda: get_tags(master), {"hub.pump.x": "a", "hub.b.x": "b"})


@pytest.mark.parametrize("servers, through_master", [(LISTEN, True), (POLL, False)], indirect=["servers"])
def test_slave(servers, through_master):
    def get_devices():
        devices = master.call("GET", "/devices")
        return [(d["name"], d["enabled"], d["poll_interval"], bool(d["listen_enabled"])) for d in devices]

    master, slave = servers
    [(_, *settings)] = get_devices()
    if through_master:
        master.change("PATCH", "/devices/hub/forward/device", {"name": "house"})
    else:
        slave.change("PATCH", "/device", {"name": "house"})

    wait_for(lambda: get_tags(master), {"house.a.x": "a", "house.b.x": "b"})
    wait_for(lambda: get_watcher(master), ("AVAILABLE($house.a.x)", True))
    wait_for(get_devices, [("house", *settings)])
    assert master.get_ports()["house.a.x"]["old_ids"] == ["hub.a.x"]
    wait_for(lambda: master.get_ports()["house.a.x"]["online"], True)
    wait_for(master.get_port_events, [("port-rename", f"hub.{i}.x", f"house.{i}.x") for i in "ab"])

    # It must still be in sync
    rename_peripheral(slave, "a", "pump")
    wait_for(lambda: get_tags(master), {"house.pump.x": "a", "house.b.x": "b"})
    master.stop()
    master.start()
    master.wait_started()
    wait_for(lambda: get_watcher(master), ("AVAILABLE($house.pump.x)", True))
    assert get_tags(master) == {"house.pump.x": "a", "house.b.x": "b"}


def test_slave_while_master_is_off(servers):
    master, slave = servers
    master.stop()
    slave.change("PATCH", "/device", {"name": "house"})
    master.start()
    master.wait_started()

    wait_for(lambda: get_tags(master), {"house.a.x": "a", "house.b.x": "b"})
    wait_for(lambda: get_watcher(master), ("AVAILABLE($house.a.x)", True))
    assert master.get_ports()["house.a.x"]["old_ids"] == ["hub.a.x"]
    assert [d["name"] for d in master.call("GET", "/devices")] == ["house"]


@pytest.mark.parametrize("servers", [LISTEN], ids=["listen"], indirect=True)
def test_taken_prefixes(servers):
    """Should refuse names that would mix up the ports of a slave with those of others."""

    master, slave = servers
    add_switches(master, "house", "x")
    reserved = {"status": 400, "error": "reserved-prefix"}

    params = {"port_ids": ["x"]}
    for name in ("hub", "hub.more"):
        error = master.call("POST", "/peripherals", {"driver": DRIVER, "name": name, "params": params})
        assert error == reserved | {"prefix": "hub"}
    assert master.call("POST", "/ports", {"id": "hub.v", "type": "number"}) == reserved | {"prefix": "hub"}
    error = master.call("PATCH", "/devices/hub/forward/device", {"name": "house"})
    assert error == reserved | {"prefix": "house"}
    assert slave.call("GET", "/device")["name"] == "hub"
    assert get_tags(master) == {"hub.a.x": "a", "hub.b.x": "b", "house.x": ""}


def test_config_of_older_version(make_servers, tmp_path):
    """Should turn the ports of the config file into a peripheral, and keep what was saved for them."""

    config = """
        ports = [{ driver = "qtoggleserver.drivers.ports.gpio.GPIO", no = 4, def_output = true }]
        port_mappings = { gpio5 = "unused" }
    """
    record = {"id": "gpio4", "tag": "t", "display_name": "Pump", "enabled": False, "output": True, "read_interval": 5}
    (tmp_path / "main.json").write_text(json.dumps({"ports": [record]}))
    [server] = make_servers("main", config=config)

    def check():
        port = server.get_ports()["gpio4"]
        assert (port["tag"], port["display_name"], port["enabled"]) == ("t", "Pump", False)
        assert not {"output", "read_interval"} & port.keys()
        peripherals = [(p["driver"], p["params"]) for p in server.call("GET", "/peripherals")]
        params = {"ports": {"gpio4": {"no": 4, "output": True}}}
        assert peripherals == [("qtoggleserver.drivers.peripherals.gpio.GPIO", params)]

    check()
    server.stop()
    server.start()
    server.wait_started()
    check()
