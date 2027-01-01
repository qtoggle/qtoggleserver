import asyncio
import time
import types

import pytest

from qtoggleserver import peripherals, persist
from qtoggleserver.conf import settings
from qtoggleserver.core import events as core_events
from qtoggleserver.core import main as core_main
from qtoggleserver.core import port_prefixes
from qtoggleserver.core import ports as core_ports
from qtoggleserver.core import responses as core_responses
from qtoggleserver.core.references import Renames
from qtoggleserver.slaves import devices as slaves_devices
from qtoggleserver.slaves import events as slaves_events
from qtoggleserver.slaves import exceptions
from qtoggleserver.slaves.devices import Slave
from qtoggleserver.slaves.ports import SlavePort
from tests.unit.qtoggleserver.mock.ports import MockNumberPort


@pytest.fixture
async def slave() -> Slave:
    return Slave(
        name="slave1",
        scheme="http",
        host="192.168.1.2",
        port=80,
        path="",
        admin_password="",
    )


@pytest.fixture
def mock_http_client(mocker):
    http_client = mocker.MagicMock()
    http_client.fetch = mocker.AsyncMock(return_value=types.SimpleNamespace(error=None, code=200))
    mocker.patch("qtoggleserver.slaves.devices.AsyncHTTPClient", return_value=http_client)

    return http_client


class TestInterceptError:
    """Test Slave.intercept_error() attribute name adaptation."""

    async def test_expression_field(self, slave) -> None:
        """Test that an invalid expression field is prefixed with device_."""
        error = core_responses.HTTPError(400, "invalid-field", field="expression")
        intercepted = slave.intercept_error(error)
        assert isinstance(intercepted, core_responses.HTTPError)
        assert intercepted.params["field"] == "device_expression"

    async def test_history_field(self, slave) -> None:
        """Test that an invalid history_* field is prefixed with device_."""
        error = core_responses.HTTPError(400, "invalid-field", field="history_interval")
        intercepted = slave.intercept_error(error)
        assert intercepted.params["field"] == "device_history_interval"

    async def test_other_field_unchanged(self, slave) -> None:
        """Test that other invalid fields are passed through untouched."""
        error = core_responses.HTTPError(400, "invalid-field", field="name")
        assert slave.intercept_error(error) is error

    async def test_other_code_unchanged(self, slave) -> None:
        """Test that errors with a different code are passed through untouched."""
        error = core_responses.HTTPError(400, "no-such-attribute", field="expression")
        assert slave.intercept_error(error) is error

    async def test_non_http_error_unchanged(self, slave) -> None:
        """Test that non-HTTP errors are passed through untouched."""
        error = core_responses.Timeout()
        assert slave.intercept_error(error) is error


class TestAPICallError:
    """Test error propagation through Slave._api_call()."""

    async def test_intercepted_error_propagated(self, slave, mock_http_client, mocker) -> None:
        """Test that the error adapted by intercept_error() is the one being raised."""
        mocker.patch.object(
            core_responses,
            "parse",
            side_effect=core_responses.HTTPError(400, "invalid-field", field="expression"),
        )

        with pytest.raises(core_responses.HTTPError) as exc_info:
            await slave._api_call("PATCH", "/device", {"expression": "BAD("})

        assert exc_info.value.params["field"] == "device_expression"

    async def test_untouched_error_propagated(self, slave, mock_http_client, mocker) -> None:
        """Test that an error which intercept_error() leaves alone is propagated as-is."""
        error = core_responses.HTTPError(400, "invalid-field", field="name")
        mocker.patch.object(core_responses, "parse", side_effect=error)

        with pytest.raises(core_responses.HTTPError) as exc_info:
            await slave._api_call("PATCH", "/device", {"name": ""})

        assert exc_info.value is error


class TestAPICallRetry:
    """Test which failed calls Slave._api_call() retries."""

    @pytest.fixture(autouse=True)
    def setup(self, slave, mocker) -> None:
        slave._enabled = True
        mocker.patch.object(settings.slaves, "retry_interval", 0)
        mocker.patch.object(settings.slaves, "retry_count", 3)

    async def test_retries_write_that_never_reached_slave(self, slave, mock_http_client, mocker) -> None:
        mocker.patch.object(core_responses, "parse", side_effect=[core_responses.ConnectionRefused(), None])

        await slave._api_call("PATCH", "/ports/p1/value", 1)

        assert mock_http_client.fetch.call_count == 2

    async def test_does_not_retry_write_timeout(self, slave, mock_http_client, mocker) -> None:
        """The write may have reached the slave, so repeating it isn't safe."""

        mocker.patch.object(core_responses, "parse", side_effect=[core_responses.Timeout(), None])

        with pytest.raises(core_responses.Timeout):
            await slave._api_call("PATCH", "/ports/p1/value", 1)

        assert mock_http_client.fetch.call_count == 1

    async def test_does_not_retry_read_timeout(self, slave, mock_http_client, mocker) -> None:
        """A timeout already took a full timeout interval; repeating it only delays the error."""

        mocker.patch.object(core_responses, "parse", side_effect=[core_responses.Timeout(), {"name": "s"}])

        with pytest.raises(core_responses.Timeout):
            await slave._api_call("GET", "/device")

        assert mock_http_client.fetch.call_count == 1

    @pytest.mark.parametrize("method", ["GET", "PATCH"])
    async def test_retries_busy_answer(self, method, slave, mock_http_client, mocker) -> None:
        """The spec says a request answered with `busy` should be repeated later."""

        error = core_responses.HTTPError(500, "busy")
        mocker.patch.object(core_responses, "parse", side_effect=[error, None])

        await slave._api_call(method, "/ports/p1/value", 1)

        assert mock_http_client.fetch.call_count == 2

    @pytest.mark.parametrize("method", ["GET", "PATCH"])
    async def test_does_not_retry_error_answer(self, method, slave, mock_http_client, mocker) -> None:
        error = core_responses.HTTPError(500, "port-error")
        mocker.patch.object(core_responses, "parse", side_effect=[error, None])

        with pytest.raises(core_responses.HTTPError):
            await slave._api_call(method, "/ports/p1/value", 1)

        assert mock_http_client.fetch.call_count == 1

    async def test_gives_up_after_retry_count(self, slave, mock_http_client, mocker) -> None:
        mocker.patch.object(core_responses, "parse", side_effect=core_responses.ConnectionRefused())

        with pytest.raises(core_responses.ConnectionRefused):
            await slave._api_call("PATCH", "/ports/p1/value", 1)

        assert mock_http_client.fetch.call_count == 4

    async def test_retries_do_not_block_parallel_caller(self, slave, mock_http_client, mocker) -> None:
        """Retries must not take more parallel caller slots, or a call failing more than once never returns."""

        mocker.patch.object(core_responses, "parse", side_effect=core_responses.ConnectionRefused())

        async with asyncio.timeout(5):
            with pytest.raises(core_responses.ConnectionRefused):
                await slave.api_call("PATCH", "/ports/p1/value", 1)

        assert mock_http_client.fetch.call_count == 4

    async def test_newer_call_to_same_path_cancels_retry(self, slave, mock_http_client, mocker) -> None:
        """A newer call to the same path replaces a waiting retry, so an older write can't override a newer one."""

        async def newer_call(_) -> None:
            slave._last_api_call_refs[("PATCH", "/ports/p1/value")] = {}

        mocker.patch("qtoggleserver.slaves.devices.asyncio.sleep", side_effect=newer_call)
        mocker.patch.object(core_responses, "parse", side_effect=[core_responses.ConnectionRefused(), None])

        with pytest.raises(core_responses.ConnectionRefused):
            await slave._api_call("PATCH", "/ports/p1/value", 1)

        assert mock_http_client.fetch.call_count == 1

    async def test_newer_call_to_other_path_keeps_retry(self, slave, mock_http_client, mocker) -> None:
        async def newer_call(_) -> None:
            slave._last_api_call_refs[("GET", "/device")] = {}

        mocker.patch("qtoggleserver.slaves.devices.asyncio.sleep", side_effect=newer_call)
        mocker.patch.object(core_responses, "parse", side_effect=[core_responses.ConnectionRefused(), None])

        await slave._api_call("PATCH", "/ports/p1/value", 1)

        assert mock_http_client.fetch.call_count == 2

    async def test_poll_does_not_retry(self, slave, mock_http_client, mocker) -> None:
        """The poll loop counts failed polls itself, to tell when the slave goes offline."""

        slave._poll_started = True
        mocker.patch.dict("qtoggleserver.slaves.devices._slaves_by_name", {"slave1": slave}, clear=True)
        mocker.patch.object(slave, "_handle_offline")
        mocker.patch.object(core_responses, "parse", side_effect=core_responses.ConnectionRefused())

        await slave._poll_once()

        assert mock_http_client.fetch.call_count == 1


@pytest.fixture
async def local_port_maker(mocker):
    """Create local (non-slave) ports and remove them when the test ends."""
    mocker.patch("asyncio.Lock")
    created = []

    async def make(port_id: str) -> MockNumberPort:
        port = (await core_ports.load([{"driver": MockNumberPort, "port_id": port_id, "value": None}]))[0]
        created.append(port)
        return port

    yield make

    for port in created:
        await port.remove(persisted_data=False)


class TestAddNameClash:
    """Test that a slave is refused when its name would reserve a prefix a local port already holds."""

    @pytest.fixture(autouse=True)
    def isolate_slaves(self, mocker) -> None:
        mocker.patch.dict("qtoggleserver.slaves.devices._slaves_by_name", {}, clear=True)

    async def test_refuses_name_used_by_local_port(self, local_port_maker, mock_persist_driver) -> None:
        await local_port_maker("slave1.port2")

        with pytest.raises(exceptions.DeviceAlreadyExists):
            await slaves_devices.add(
                scheme="http",
                host="192.168.1.2",
                port=80,
                path="",
                poll_interval=10,
                listen_enabled=False,
                name="slave1",
                enabled=False,
            )

        assert slaves_devices.get("slave1") is None

    async def test_allows_name_equal_to_local_port_id(self, local_port_maker, mock_persist_driver) -> None:
        await local_port_maker("slave1")

        slave = await slaves_devices.add(
            scheme="http",
            host="192.168.1.2",
            port=80,
            path="",
            poll_interval=10,
            listen_enabled=False,
            name="slave1",
            enabled=False,
        )

        assert slaves_devices.get("slave1") is slave


class TestRenameNameClash:
    """Test that renaming a slave into a prefix held by a local port is refused."""

    @pytest.fixture(autouse=True)
    def isolate_slaves(self, mocker) -> None:
        mocker.patch.dict("qtoggleserver.slaves.devices._slaves_by_name", {}, clear=True)

    async def test_refuses_new_name_used_by_local_port(self, slave, local_port_maker) -> None:
        await local_port_maker("slave2.port2")

        with pytest.raises(exceptions.DeviceAlreadyExists):
            await slave._handle_rename("slave2")

    async def test_slave_disabled_before_refusing(self, slave, local_port_maker, mocker) -> None:
        """Test that the spec's "the slave must be disabled" holds for a clashing rename."""
        await local_port_maker("slave2.port2")
        mocker.patch.object(slave, "is_enabled", return_value=True)
        mocker.patch.object(slave, "trigger_update")
        disable = mocker.patch.object(slave, "disable")

        with pytest.raises(exceptions.DeviceAlreadyExists):
            await slave._handle_rename("slave2")

        disable.assert_awaited_once()

    async def test_refused_through_name_change_event(self, slave, local_port_maker) -> None:
        await local_port_maker("slave2.port2")

        with pytest.raises(exceptions.DeviceAlreadyExists):
            await slave.update_cached_attrs({"name": "slave2"})

        assert slave.get_name() == "slave1"

    async def test_error(self, slave, local_port_maker, mocker, mock_persist_driver) -> None:
        """Test that the slave tells why it is disabled, also after a restart, until it is enabled again."""

        await local_port_maker("slave2.port2")
        update = mocker.patch.object(core_events, "trigger")
        slave._enabled = True
        with pytest.raises(exceptions.DeviceAlreadyExists):
            await slave._handle_rename("slave2")

        assert not slave.is_enabled()
        assert '"slave2"' in slave.to_json()["error"]
        event = update.call_args.args[0]
        assert isinstance(event, slaves_events.SlaveDeviceUpdate)
        assert (await event.make_params())["error"] == slave.to_json()["error"]

        loaded = Slave(**slave.prepare_for_save())
        assert loaded.to_json()["error"] == slave.to_json()["error"]
        await loaded.enable()
        assert loaded.to_json()["error"] is None
        await loaded.disable()

    async def test_allows_new_name_equal_to_local_port_id(self, slave, local_port_maker, mock_persist_driver) -> None:
        await local_port_maker("slave2")

        await slave._handle_rename("slave2")


class TestRenamePorts:
    async def test_keeps_whole_records(self, slave, mock_persist_driver) -> None:
        """Test that renaming keeps the saved settings of the slave's ports, not just their ids."""

        mock_persist_driver.enable_samples_support()
        record = {"id": "slave1.port1", "expression": "ADD($a, 1)", "tag": "t", "attrs": {"type": "number"}}
        await persist.insert("slave_ports", dict(record))
        await persist.insert("slave_ports", {"id": "other.port1", "expression": "1"})

        for id_ in ("slave1.port1", "other.port1"):
            await persist.save_sample("value_history", id_, 1000, 1.0)

        await slave._handle_rename("slave2")

        records = {r["id"]: r for r in await persist.query("slave_ports")}
        assert set(records) == {"slave2.port1", "other.port1"}
        old_ids = records["slave2.port1"].pop("old_ids")
        assert [id_ for id_, _ in old_ids] == ["slave1.port1"]
        assert records["slave2.port1"] == dict(record, id="slave2.port1")
        assert records["other.port1"]["expression"] == "1"
        assert {r["oid"] for r in await persist.query("value_history")} == {"slave2.port1", "other.port1"}

    async def test_enabled_slave(self, slave, mock_persist_driver, mocker) -> None:
        """Test that the ports of an enabled slave go away first, after saving what isn't saved yet."""

        mocker.patch.object(slave, "is_enabled", return_value=True)
        mocker.patch.object(slave, "_enabled", True)
        port = await core_ports.load_one(SlavePort, {"slave": slave, "attrs": {"id": "port1", "type": "number"}})
        await port.set_attr("tag", "new")
        port.save_asap()

        await slave._handle_rename("slave2")

        assert core_ports.get("slave1.port1") is None
        assert [(r["id"], r["tag"]) for r in await persist.query("slave_ports")] == [("slave2.port1", "new")]

    @pytest.mark.parametrize("fails", [False, True])
    async def test_failed_move(self, slave, mock_persist_driver, mocker, fails) -> None:
        """Test that the settings stay saved under the old ids if they can't be moved."""

        mocker.patch.object(slaves_devices, "add", side_effect=OSError)  # the slave isn't there to be added back
        await persist.insert("slave_ports", {"id": "slave1.port1", "tag": "t"})
        if fails:
            mocker.patch("qtoggleserver.core.ports.move_port_data", side_effect=OSError)

        replace = mocker.patch("qtoggleserver.core.references.replace")

        replace_events = await slave._handle_rename("slave2")
        port_ids = {} if fails else {"slave1.port1": "slave2.port1"}
        replace.assert_awaited_once_with(Renames(port_ids=port_ids, slave_names={"slave1": "slave2"}))
        with pytest.raises(OSError):
            await slaves_devices._handle_rename(slave, "slave2", replace_events)

        assert [r["id"] for r in await persist.query("slave_ports")] == ["slave1.port1" if fails else "slave2.port1"]

    async def test_references(self, slave, mock_num_port1, mocker) -> None:
        """Test that an expression gets the new name and the new port ids in a single change, and runs again."""

        mock_num_port1.set_writable(True)
        await mock_num_port1.set_attr("expression", "ADD($slave1.port1, #slave1:uptime, #slave10:uptime, #:uptime)")
        trigger_update = mocker.patch.object(mock_num_port1, "trigger_update")
        await persist.insert("slave_ports", {"id": "slave1.port1", "expression": "#slave1:uptime"})
        assert "#slave1:" in mock_num_port1.get_expression().get_deps()

        await slave._handle_rename("slave2")

        expression = "ADD($slave2.port1, #slave2:uptime, #slave10:uptime, #:uptime)"
        assert await mock_num_port1.get_attr("expression") == expression
        assert "#slave2:" in mock_num_port1.get_expression().get_deps()
        assert "#slave1:" not in mock_num_port1.get_expression().get_deps()
        trigger_update.assert_called_once()

    async def test_references_without_ports(self, slave, mock_num_port1, mock_persist_driver, mocker) -> None:
        mock_persist_driver.enable_samples_support()
        rename_samples = mocker.patch("qtoggleserver.core.history.rename_samples")
        mock_num_port1.set_writable(True)
        await mock_num_port1.set_attr("expression", "#slave1:uptime")

        await slave._handle_rename("slave2")

        assert await mock_num_port1.get_attr("expression") == "#slave2:uptime"
        rename_samples.assert_not_called()

    async def test_references_when_refused(self, slave, mock_num_port1, local_port_maker) -> None:
        """Test that nothing changes if the slave can't have its new name."""

        await local_port_maker("slave2.port2")
        mock_num_port1.set_writable(True)
        await mock_num_port1.set_attr("expression", "#slave1:uptime")

        with pytest.raises(exceptions.DeviceAlreadyExists):
            await slave._handle_rename("slave2")

        assert await mock_num_port1.get_attr("expression") == "#slave1:uptime"

    @pytest.mark.parametrize("kind", ["poll", "listen"])
    async def test_noticed_by_own_task(self, slave, mocker, kind) -> None:
        """Test that a rename isn't cancelled by the task that notices it, which it stops. The slave has no ports, whose
        removal could hide this."""

        async def slow_query(*args, **kwargs) -> list:
            await asyncio.sleep(0)
            return []

        mocker.patch("qtoggleserver.persist.query", slow_query)
        rename = mocker.patch("qtoggleserver.slaves.devices._handle_rename")

        async def loop() -> None:
            with pytest.raises(exceptions.DeviceRenamed):
                await slave.update_cached_attrs({"name": "slave2"})

        mocker.patch.object(slave, f"_{kind}_loop", loop)
        slave._enabled = True
        if kind == "poll":
            slave._start_polling()
            await slave._poll_task
        else:
            slave._start_listening()
            await slave._listen_task

        rename.assert_called_once_with(slave, "slave2", mocker.ANY)


@pytest.fixture
def port_events(mocker) -> list:
    """The events of ports, each along with whether its port is loaded."""

    events = []

    async def trigger(event) -> None:
        if isinstance(event, core_events.PortRename):
            loaded = core_ports.get(event.get_new_id()) is not None
            events.append(("port-rename", event.get_id(), event.get_new_id(), loaded))
        elif isinstance(event, core_events.PortEvent):
            events.append((event.TYPE, event.get_port().get_id()))

    mocker.patch("qtoggleserver.core.events.trigger", trigger)

    return events


async def remove_slave_ports() -> None:
    for port in list(core_ports.get_all()):
        if isinstance(port, SlavePort):
            await port.remove(trigger_event=False)


class TestPortRenameEvent:
    ATTRS = {"id": "port1", "type": "number", "enabled": False, "writable": True, "display_name": "Pump"}

    @pytest.fixture(autouse=True)
    async def isolate_slaves(self, mocker, slave) -> None:
        mocker.patch.dict("qtoggleserver.slaves.devices._slaves_by_name", {"slave1": slave}, clear=True)
        yield
        await remove_slave_ports()

    async def add_port(self, slave, **attrs) -> SlavePort:
        return await slave._add_port(self.ATTRS | attrs)

    async def rename(self, slave, id_: str = "port1", new_id: str = "port2") -> None:
        await slave.handle_event({"type": "port-rename", "params": {"id": id_, "new_id": new_id}}, 1000)

    async def test_loaded_port(self, slave, port_events, mock_num_port1, mock_persist_driver) -> None:
        """Test that the port keeps what the master has for it, and its values."""

        mock_persist_driver.enable_samples_support()
        port = await self.add_port(slave)
        await port.set_attr("tag", "t")
        port.save_asap()
        port._last_read_value, port._last_written_value = (5, 1000), (6, 900)
        mock_num_port1.set_writable(True)
        await mock_num_port1.set_attr("expression", "$slave1.port1")
        await persist.save_sample("value_history", "slave1.port1", 1000, 1.0)
        port_events.clear()

        await self.rename(slave)

        assert [e for e in port_events if e[1] != "nid1"] == [("port-rename", "slave1.port1", "slave1.port2", True)]
        assert core_ports.get("slave1.port1") is None
        new_port = core_ports.get("slave1.port2")
        assert new_port.get_remote_id() == "port2"
        assert await new_port.get_attr("id") == "slave1.port2"
        assert await new_port.get_attr("tag") == "t"
        assert await new_port.get_attr("display_name") == "Pump"
        assert new_port.get_last_read_value() == 5
        assert new_port.get_last_written_value() == 6
        assert await mock_num_port1.get_attr("expression") == "$slave1.port2"
        assert [(r["id"], r["tag"]) for r in await persist.query("slave_ports")] == [("slave1.port2", "t")]
        assert [r["oid"] for r in await persist.query("value_history")] == ["slave1.port2"]

    async def test_provisioning(self, slave) -> None:
        """Test that changes made while the slave was offline still reach it after the rename."""

        port = await self.add_port(slave)
        await port.set_attr("display_name", "Changed")
        port._provisioning.add("value")
        port._cached_value, port._cached_value_time_ms = 7, 1000
        port.save_asap()

        await self.rename(slave)

        new_port = core_ports.get("slave1.port2")
        assert new_port.get_provisioning_attrs() == {"display_name": "Changed"}
        assert new_port.get_provisioning_value() == 7

    async def test_port_already_fetched(self, slave, port_events) -> None:
        """Test that the old data wins if the port was fetched under its new id before the event came."""

        await persist.insert("slave_ports", {"id": "slave1.port1", "tag": "old"})
        port = await self.add_port(slave, id="port2", display_name="Fetched")
        await port.set_attr("tag", "new")
        port_events.clear()

        await self.rename(slave)

        new_port = core_ports.get("slave1.port2")
        assert await new_port.get_attr("tag") == "old"
        assert await new_port.get_attr("display_name") == "Fetched"
        assert port_events == [("port-rename", "slave1.port1", "slave1.port2", True), ("port-add", "slave1.port2")]

    async def test_unloaded_port(self, slave, port_events) -> None:
        await persist.insert("slave_ports", {"id": "slave1.port1", "tag": "t"})

        await self.rename(slave)

        assert port_events == [("port-rename", "slave1.port1", "slave1.port2", False)]
        assert [(r["id"], r["tag"]) for r in await persist.query("slave_ports")] == [("slave1.port2", "t")]

    async def test_unknown_port(self, slave, port_events) -> None:
        port = await self.add_port(slave, id="port2")
        port_events.clear()

        await self.rename(slave)

        assert port_events == []
        assert core_ports.get("slave1.port2") is port

    async def test_storage_failure(self, slave, port_events, mocker) -> None:
        """Test that the port is still there, as a new one, and that its old data isn't lost."""

        port = await self.add_port(slave)
        await port.set_attr("tag", "t")
        port.save_asap()
        port_events.clear()
        mocker.patch("qtoggleserver.core.ports.move_port_data", side_effect=OSError)

        await self.rename(slave)

        assert port_events == [("port-remove", "slave1.port1"), ("port-add", "slave1.port2")]
        assert (await persist.get("slave_ports", "slave1.port1"))["tag"] == "t"

    async def test_chained(self, slave, port_events) -> None:
        """Test two renames, one into the old id of the other, in the order that the slave sends them."""

        for id_ in ("port1", "port2"):
            port = await self.add_port(slave, id=id_)
            await port.set_attr("tag", id_)
            port.save_asap()
        port_events.clear()

        await self.rename(slave, "port2", "port3")
        await self.rename(slave, "port1", "port2")

        assert {r["id"]: r["tag"] for r in await persist.query("slave_ports")} == {
            "slave1.port3": "port2",
            "slave1.port2": "port1",
        }
        assert [e[2] for e in port_events if e[0] == "port-rename"] == ["slave1.port3", "slave1.port2"]

    @pytest.mark.parametrize("online", [True, False])
    async def test_listen_loop(self, slave, mocker, online) -> None:
        """Test that the rename is handled, also before the slave counts as online, and that the ports are saved.
        Going online saves them by itself."""

        slave._online = online
        slave._listen_session_id = "session"
        fetch = mocker.AsyncMock(side_effect=[mocker.Mock(), asyncio.CancelledError])
        mocker.patch("qtoggleserver.slaves.devices.AsyncHTTPClient").return_value.fetch = fetch
        event = {"type": "port-rename", "params": {"id": "port1", "new_id": "port2"}}
        mocker.patch("qtoggleserver.core.responses.parse", return_value=[event])
        handle_event = mocker.patch.object(slave, "handle_event")

        async def stop() -> None:
            slave._listen_session_id = None

        handle_online = mocker.patch.object(slave, "_handle_online", side_effect=stop)
        save_ports = mocker.patch.object(slave, "_save_ports", side_effect=stop)
        await slave._listen_loop()

        handle_event.assert_awaited_once_with(event, mocker.ANY)
        assert (save_ports.await_count, handle_online.await_count) == ((1, 0) if online else (0, 1))


class TestMissedPortRenames:
    """Test that renamed ports are found by their old ids, each time the ports are fetched."""

    @pytest.fixture(autouse=True)
    async def set_up(self, mocker, slave) -> None:
        mocker.patch.dict("qtoggleserver.slaves.devices._slaves_by_name", {"slave1": slave}, clear=True)
        yield
        await remove_slave_ports()

    @pytest.fixture(params=["fetch", "poll"])
    def sync(self, request, slave, mocker):
        """A function that makes the master fetch the given ports: their ids, each with its old ids."""

        async def sync(ports: dict[str, list[str]]) -> None:
            attrs = [
                {"id": id_, "type": "number", "enabled": False, "writable": True} | ({"old_ids": old} if old else {})
                for id_, old in ports.items()
            ]

            async def api_call(method, path, *args, **kwargs):
                return [dict(a) for a in attrs] if path == "/ports" else {"name": "slave1"}

            mocker.patch.object(slave, "api_call", api_call)
            if request.param == "fetch":
                await slave.fetch_and_update_ports()
            else:
                slave._cached_attrs = {"name": "slave1"}
                slave._online = slave._ready = slave._poll_started = True
                slave._poll_interval = 5
                assert await slave._poll_once() == 5

        return sync

    async def add_ports(self, sync, *ids: str) -> None:
        """Add ports whose tags are their first ids."""

        await sync({id_: [] for id_ in ids})
        for id_ in ids:
            port = core_ports.get(f"slave1.{id_}")
            await port.set_attr("tag", id_)
            port.save_asap()

    async def get_tags(self) -> dict[str, str]:
        ports = [p for p in core_ports.get_all() if isinstance(p, SlavePort)]
        return {p.get_remote_id(): await p.get_attr("tag") for p in ports}

    @pytest.mark.parametrize(
        "ids, ports, tags",
        [
            ("a", {"b": ["a"]}, {"b": "a"}),
            ("a", {"c": ["a", "b"]}, {"c": "a"}),
            ("ab", {"c": ["a", "b"]}, {"c": "b"}),  # the most recent one that is known
            ("ab", {"c": ["a"], "a": ["b"]}, {"c": "a", "a": "b"}),
            ("ab", {"a": ["b"], "c": ["a"]}, {"c": "a", "a": "b"}),
            ("a", {"c": ["a"], "a": []}, {"c": "a", "a": None}),  # a new port has the old id
            ("ab", {"a": ["b"], "b": ["a"]}, {"a": "a", "b": "b"}),  # swapped ids aren't noticed
            ("a", {"a": ["x", "b"], "b": ["a"]}, {"a": None, "b": "a"}),
            ("a", {"a": [], "b": ["x"]}, {"a": "a", "b": None}),
            ("a", {"b": ["a"], "c": ["a"]}, {"b": "a", "c": None}),
            ("a", {"c": ["a"], "a": ["a", "x"]}, {"c": "a", "a": None}),  # a port that got back its first id
        ],
    )
    async def test_found(self, sync, ids, ports, tags) -> None:
        await self.add_ports(sync, *ids)
        await sync(ports)

        assert await self.get_tags() == {id_: tag or "" for id_, tag in tags.items()}
        await sync(ports)
        assert await self.get_tags() == {id_: tag or "" for id_, tag in tags.items()}

    async def test_events(self, sync, port_events) -> None:
        """Test that consumers are told about the rename, with the slave's name, and that the list has it, too."""

        await self.add_ports(sync, "a")
        port_events.clear()
        await sync({"b": ["a"]})

        assert [e for e in port_events if e[0] != "port-update"] == [
            ("port-rename", "slave1.a", "slave1.b", True),
        ]
        assert await core_ports.get("slave1.b").get_attr("old_ids") == ["slave1.a"]
        assert (await core_ports.get("slave1.b").get_attrs())["old_ids"] == ["slave1.a"]

        await core_ports.get("slave1.b").save()
        assert [id_ for id_, _ in (await persist.get("slave_ports", "slave1.b"))["old_ids"]] == ["slave1.a"]

    async def test_saved_port(self, sync) -> None:
        """Test that ports with only saved data are known, too."""

        await persist.insert("slave_ports", {"id": "slave1.a", "tag": "t"})
        await sync({"b": ["a"]})

        assert await self.get_tags() == {"b": "t"}

    async def test_event_after_fetch(self, sync, slave, port_events) -> None:
        """Test that events about renames that were already found don't rename the ports that have the old ids now."""

        await self.add_ports(sync, "a", "b")
        await sync({"c": ["a"], "a": ["b"]})
        port_events.clear()
        for id_, new_id in (("a", "c"), ("b", "a")):
            await slave.handle_event({"type": "port-rename", "params": {"id": id_, "new_id": new_id}}, 1000)

        assert port_events == []
        assert await self.get_tags() == {"c": "a", "a": "b"}

    async def test_failure(self, sync, mocker) -> None:
        """Test that the other ports are still updated."""

        await self.add_ports(sync, "a", "b")
        handle = Slave._handle_port_rename

        async def fail(slave, id: str, new_id: str) -> None:
            if id == "a":
                raise OSError()
            await handle(slave, id, new_id)

        mocker.patch.object(Slave, "_handle_port_rename", fail)
        await sync({"c": ["a"], "d": ["b"]})

        assert await self.get_tags() == {"c": "", "d": "b"}

    @pytest.mark.parametrize("sync", ["poll"], indirect=True)
    async def test_storage_failure(self, sync, slave, mocker) -> None:
        """Test that polling goes on, and that the rename is still found the next time."""

        await self.add_ports(sync, "a")
        patched = mocker.patch("qtoggleserver.core.ports.get_unloaded_ids", side_effect=OSError)
        await sync({"b": ["a"]})
        assert await self.get_tags() == {"a": "a"}

        mocker.stop(patched)
        await sync({"b": ["a"]})
        assert await self.get_tags() == {"b": "a"}


class TestSlaveRenameEvents:
    """Test the events about the ports of a slave that is renamed."""

    @pytest.fixture(autouse=True)
    async def set_up(self, mocker, slave) -> None:
        mocker.patch.dict("qtoggleserver.slaves.devices._slaves_by_name", {"slave1": slave}, clear=True)
        mocker.patch.object(Slave, "wait_online")
        self.device_attrs = {"name": "slave2", "flags": []}
        self.ports = [{"id": id_, "type": "number", "enabled": False, "writable": True} for id_ in ("port1", "port2")]

        async def api_call(slave, method, path, *args, **kwargs):
            return [dict(p) for p in self.ports] if path == "/ports" else dict(self.device_attrs)

        mocker.patch.object(Slave, "api_call", api_call)
        slave._enabled = True
        for attrs in self.ports:
            await slave._add_port(attrs)
        yield
        for new_slave in list(slaves_devices.get_all()):
            await slaves_devices.remove(new_slave)
        await remove_slave_ports()

    async def rename(self, slave) -> None:
        replace_events = await slave._handle_rename("slave2")
        await slaves_devices._handle_rename(slave, "slave2", replace_events)
        await asyncio.sleep(0.01)  # the new slave also loads its saved ports in the background

    async def test_ports_come_back(self, slave, port_events) -> None:
        await self.rename(slave)

        assert [e for e in port_events if e[0] != "port-update"] == [
            ("port-rename", "slave1.port1", "slave2.port1", True),
            ("port-rename", "slave1.port2", "slave2.port2", True),
        ]

    async def test_slave_events(self, slave, mocker) -> None:
        """Test that consumers learn the new name before the slave with the old one goes away."""

        trigger = mocker.patch.object(core_events, "trigger", wraps=core_events.trigger)
        await self.rename(slave)

        events = [c.args[0] for c in trigger.call_args_list]
        events = [e for e in events if isinstance(e, slaves_events.SlaveDeviceAdd | slaves_events.SlaveDeviceRemove)]
        params = [(e.get_type(), e.get_params()["name"], e.get_params().get("old_name")) for e in events]
        assert params == [("slave-device-add", "slave2", "slave1"), ("slave-device-remove", "slave1", None)]

    @pytest.mark.parametrize("host, new_host", [("slave1", "slave2"), ("192.168.1.2", "192.168.1.2")])
    async def test_host(self, slave, mocker, host, new_host) -> None:
        """Test that a host name which is the name of the slave follows it, at once rather than when DNS does."""

        slave._host = host
        slave._cached_attrs = {"name": "slave1", "ip_address_current": "192.168.1.2"}
        set_mapping = mocker.patch("qtoggleserver.slaves.devices.system_dns.set_custom_dns_mapping")
        await self.rename(slave)

        assert slaves_devices.get("slave2").get_host() == new_host
        assert [c.args for c in set_mapping.call_args_list] == ([("slave2", "192.168.1.2")] if host == "slave1" else [])

    async def test_port_gone(self, slave, port_events, mocker) -> None:
        self.ports.pop()
        mocker.patch.object(Slave, "_load_ports")  # would bring the port back from its saved data
        await self.rename(slave)

        events = [e for e in port_events if e[0] != "port-update"]
        assert events.count(("port-rename", "slave1.port1", "slave2.port1", True)) == 1
        assert sum(e[:3] == ("port-rename", "slave1.port2", "slave2.port2") for e in events) == 1
        assert not any(e[0] == "port-add" for e in events)

    async def test_saved_ports(self, slave, port_events) -> None:
        """Test that ports that were only saved move, but don't come back, unless the slave still has them."""

        for id_ in ("gone", "disabled"):
            await persist.insert(SlavePort.PERSIST_COLLECTION, {"id": f"slave1.{id_}", "tag": id_})
        self.ports.append({"id": "disabled", "type": "number", "enabled": False, "writable": True})
        await self.rename(slave)

        assert core_ports.get("slave2.gone") is None
        assert (await persist.get(SlavePort.PERSIST_COLLECTION, "slave2.gone"))["tag"] == "gone"
        assert [e for e in port_events if "gone" in e[1]] == [("port-rename", "slave1.gone", "slave2.gone", False)]
        assert await core_ports.get("slave2.disabled").get_attr("tag") == "disabled"
        assert ("port-add", "slave2.disabled") in port_events

        # It only matters for the rename
        new_slave = slaves_devices.get("slave2")
        await new_slave.disable()
        await new_slave.enable()
        await asyncio.sleep(0.01)
        assert core_ports.get("slave2.gone") is not None

    @pytest.mark.parametrize("method", ["remove", "fetch_and_update_device"])
    async def test_slave_gone(self, slave, port_events, mocker, method) -> None:
        replace_events = await slave._handle_rename("slave2")
        assert port_events == []
        patched = mocker.patch.object(Slave, method, side_effect=OSError)
        with pytest.raises(OSError):
            await slaves_devices._handle_rename(slave, "slave2", replace_events)

        assert port_events == [
            ("port-rename", "slave1.port1", "slave2.port1", False),
            ("port-remove", "slave2.port1"),
            ("port-rename", "slave1.port2", "slave2.port2", False),
            ("port-remove", "slave2.port2"),
        ]
        mocker.stop(patched)

    async def test_refused(self, slave, port_events, local_port_maker) -> None:
        await local_port_maker("slave2.port2")
        port_events.clear()
        with pytest.raises(exceptions.DeviceAlreadyExists):
            await slave._handle_rename("slave2")

        assert sorted(port_events) == [("port-remove", "slave1.port1"), ("port-remove", "slave1.port2")]

    async def test_failed_move(self, slave, port_events, mocker) -> None:
        mocker.patch("qtoggleserver.core.ports.move_port_data", side_effect=OSError)
        await self.rename(slave)

        events = [e for e in port_events if e[0] != "port-update"]
        assert sorted(events[:2]) == [("port-remove", "slave1.port1"), ("port-remove", "slave1.port2")]
        assert events[2:] == [("port-add", "slave2.port1"), ("port-add", "slave2.port2")]


class TestAddPortFailureIsolation:
    """Test that a port which cannot be added does not stop the remaining ones."""

    async def test_port_sync_continues_after_failure(self, slave, mock_persist_driver, mocker) -> None:
        mocker.patch.object(slave, "api_call", return_value=[{"id": "port1"}, {"id": "port2"}])
        mocker.patch.object(slave, "_save_ports")
        added = []

        async def add_port(attrs) -> None:
            if attrs["id"] == "port1":
                raise core_ports.PortLoadError("A port with id slave1.port1 already exists")
            added.append(attrs["id"])

        mocker.patch.object(slave, "_add_port", side_effect=add_port)

        await slave.fetch_and_update_ports()

        assert added == ["port2"]

    async def test_port_load_continues_after_failure(self, slave, mocker) -> None:
        mocker.patch(
            "qtoggleserver.persist.query",
            new_callable=mocker.AsyncMock,
            return_value=[{"id": "slave1.port1"}, {"id": "slave1.port2"}],
        )
        loaded = []

        async def add_port(attrs) -> None:
            if attrs["id"] == "port1":
                raise core_ports.PortLoadError("A port with id slave1.port1 already exists")
            loaded.append(attrs["id"])

        mocker.patch.object(slave, "_add_port", side_effect=add_port)

        await slave._load_ports()

        assert loaded == ["port2"]


class TestLoadNameClash:
    """Test that slaves win the clashes that only old persisted data can have, since they reserve their names first."""

    @pytest.fixture(autouse=True)
    def isolate_slaves(self, mocker) -> None:
        mocker.patch.dict("qtoggleserver.slaves.devices._slaves_by_name", {}, clear=True)
        mocker.patch("qtoggleserver.slaves.devices._loaded_slaves", [])

    @pytest.fixture
    def persisted_slave1(self, mocker, request):
        mocker.patch(
            "qtoggleserver.persist.query",
            new_callable=mocker.AsyncMock,
            return_value=[
                {
                    "id": "slave1",
                    "scheme": "http",
                    "host": "192.168.1.2",
                    "port": 80,
                    "path": "",
                    "enabled": getattr(request, "param", False),
                }
            ],
        )

    async def test_slave_wins(self, persisted_slave1, local_port_maker) -> None:
        await slaves_devices.load()

        assert port_prefixes.get_owner("slave1.port2").get_name() == "slave1"
        with pytest.raises(core_ports.PortLoadErrors):
            await local_port_maker("slave1.port2")

    async def test_peripheral_becomes_unavailable(self, persisted_slave1, mock_persist_driver) -> None:
        await slaves_devices.load()
        driver = "tests.unit.qtoggleserver.mock.peripherals.MockPeripheral"
        p = await peripherals.manager.add_or_keep({"driver": driver, "name": "slave1", "params": {"dummy_param": "v"}})
        try:
            assert "slave1" in p.get_error()
        finally:
            await peripherals.remove(p.get_id())

    @pytest.mark.parametrize("persisted_slave1", [True, False], indirect=True)
    async def test_starts_only_enabled_ones(self, persisted_slave1, mocker, request) -> None:
        enable = mocker.patch.object(Slave, "enable")
        trigger_add = mocker.patch.object(Slave, "trigger_add")

        await slaves_devices.load()
        enable.assert_not_called()
        trigger_add.assert_not_called()
        assert not slaves_devices.get_all()  # event handlers would take it for a disabled one

        await slaves_devices.start()
        assert slaves_devices.get("slave1")
        assert enable.call_count == request.node.callspec.params["persisted_slave1"]
        trigger_add.assert_called_once_with()


class TestPeripheralNameClash:
    """Test the peripheral side of the rule. A named peripheral calls its ports `<name>.<port id>`, so its name
    reserves the same prefix a slave name would."""

    @pytest.fixture(autouse=True)
    def isolate_slaves(self, mocker) -> None:
        mocker.patch.dict("qtoggleserver.slaves.devices._slaves_by_name", {}, clear=True)

    async def test_slave_refused(self, mock_peripheral1, mock_persist_driver) -> None:
        with pytest.raises(exceptions.DeviceAlreadyExists):
            await slaves_devices.add(
                scheme="http",
                host="192.168.1.2",
                port=80,
                path="",
                poll_interval=10,
                listen_enabled=False,
                name="peripheral1",
                enabled=False,
            )

    async def test_rename_refused(self, slave, mock_peripheral1) -> None:
        with pytest.raises(exceptions.DeviceAlreadyExists):
            await slave._handle_rename("peripheral1")

    async def test_removed_peripheral_gives_name_back(self, mock_persist_driver) -> None:
        driver = "tests.unit.qtoggleserver.mock.peripherals.MockPeripheral"
        p = await peripherals.add({"driver": driver, "name": "slave1.x", "params": {"dummy_param": "v"}})
        with pytest.raises(port_prefixes.PrefixInUse):
            port_prefixes.check("slave1", "slave")

        await peripherals.remove(p.get_id())
        port_prefixes.check("slave1", "slave")

    @pytest.mark.parametrize("error", [ValueError, asyncio.CancelledError])
    async def test_failed_peripheral_gives_name_back(self, mock_persist_driver, mocker, error) -> None:
        driver = "tests.unit.qtoggleserver.mock.peripherals.MockPeripheral"
        mocker.patch(f"{driver}.handle_init", side_effect=error)
        with pytest.raises(error):
            await peripherals.add({"driver": driver, "name": "slave1", "params": {"dummy_param": "v"}})

        port_prefixes.check("slave1", "slave")

    @pytest.mark.parametrize("error", [ValueError, asyncio.CancelledError])
    @pytest.mark.parametrize("step", ["cleanup_instance", "persist.remove"])
    async def test_failed_peripheral_removal(self, mock_persist_driver, mocker, step, error) -> None:
        """Test that a peripheral keeps its name exactly as long as it is in the list, wherever its removal fails."""
        driver = "tests.unit.qtoggleserver.mock.peripherals.MockPeripheral"
        p = await peripherals.add({"driver": driver, "name": "slave1", "params": {"dummy_param": "v"}})
        target = "qtoggleserver.persist.remove" if step == "persist.remove" else f"{driver}.handle_cleanup"
        patch = mocker.patch(target, side_effect=error)
        with pytest.raises(error):
            await peripherals.remove(p.get_id())
        mocker.stop(patch)

        assert ("slave1" in port_prefixes._owners_by_prefix) == (peripherals.get("slave1") is not None)
        if peripherals.get("slave1"):
            await peripherals.remove("slave1")
        assert not port_prefixes._owners_by_prefix

    async def test_failed_rename_keeps_only_old_name(self, mock_persist_driver, mocker) -> None:
        driver = "tests.unit.qtoggleserver.mock.peripherals.MockPeripheral"
        args = {"driver": driver, "name": "old", "params": {"dummy_param": "v"}}
        p = await peripherals.add(args)
        mocker.patch(f"{driver}.handle_init", side_effect=[ValueError("refused"), None, None])
        with pytest.raises(ValueError):
            await peripherals.manager.rebuild(p, args | {"name": "new"})
        assert port_prefixes._owners_by_prefix == {"old": None}

        await peripherals.manager.rebuild(peripherals.get("old"), args | {"name": None})
        assert not port_prefixes._owners_by_prefix
        for p in list(peripherals.get_all()):
            await p.cleanup_ports(persisted_data=True)
            await peripherals.remove(p.get_id())

    async def test_unavailable_peripheral_gives_name_back(self, mock_persist_driver) -> None:
        await peripherals.manager.add_or_keep({"driver": "missing.Driver", "name": "slave1", "params": {}})
        assert port_prefixes._owners_by_prefix == {"slave1": None}

        await peripherals.remove("slave1")
        assert not port_prefixes._owners_by_prefix

    async def test_nameless_slave_refused(self, mock_persist_driver) -> None:
        args = {"scheme": "http", "host": "192.168.1.2", "port": 80, "path": "", "poll_interval": 10}
        with pytest.raises(exceptions.InvalidDevice):
            await slaves_devices.add(**args, listen_enabled=False, enabled=False)

        assert not slaves_devices.get_all()

    @pytest.mark.parametrize("error", [ValueError, asyncio.CancelledError])
    async def test_failed_removal_gives_name_back(self, slave, mocker, error) -> None:
        port_prefixes.reserve("slave1", slave)
        mocker.patch.object(slave, "remove", side_effect=error)
        with pytest.raises(error):
            await slaves_devices.remove(slave)

        assert port_prefixes.get_owner("slave1.x") is None

    async def test_removed_slave_gives_name_back(self, mock_persist_driver) -> None:
        args = {"scheme": "http", "host": "192.168.1.2", "port": 80, "path": "", "poll_interval": 10}
        slave = await slaves_devices.add(**args, listen_enabled=False, name="slave1", enabled=False)
        assert port_prefixes.get_owner("slave1.x") is slave

        await asyncio.sleep(0)  # lets its tasks start
        await slaves_devices.remove(slave)
        assert port_prefixes.get_owner("slave1.x") is None


class TestValueTimes:
    """Test that values received from a slave are stamped with the latest time the slave may have taken them, so
    that a value taken before a write completed never looks newer than that write."""

    @pytest.fixture(autouse=True)
    def register_slave(self, slave, mocker) -> None:
        mocker.patch.dict("qtoggleserver.slaves.devices._slaves_by_name", {"slave1": slave}, clear=True)

    async def test_poll_stamps_with_request_start(self, slave, freezer, mocker) -> None:
        port = SlavePort(slave, {"id": "port1", "type": "number", "value": 1})
        mocker.patch.object(slave, "_get_local_ports", return_value=[port])
        handle_value_change = mocker.patch.object(slave, "_handle_value_change")
        slave._poll_started = slave._online = slave._ready = True
        started_ms = None

        async def api_call(method: str, path: str, *args, **kwargs) -> dict | list:
            nonlocal started_ms
            if path == "/device":
                return {}
            started_ms = int(time.time() * 1000)
            freezer.tick(10)
            return [{"id": "port1", "type": "number", "value": 2}]

        mocker.patch.object(slave, "api_call", side_effect=api_call)

        await slave._poll_once()

        handle_value_change.assert_called_once_with("port1", 2, 1, timestamp_ms=started_ms)

    async def test_fetch_stamps_with_request_start(self, slave, freezer, mocker) -> None:
        port = SlavePort(slave, {"id": "port1", "type": "number"})
        mocker.patch.object(slave, "_get_local_ports", return_value=[port])
        mocker.patch.object(slave, "_save_ports")
        handle_port_update = mocker.patch.object(slave, "_handle_port_update")
        started_ms = int(time.time() * 1000)

        async def api_call(*args, **kwargs) -> list:
            freezer.tick(10)
            return [{"id": "port1", "value": 2}]

        mocker.patch.object(slave, "api_call", side_effect=api_call)

        await slave.fetch_and_update_ports()

        handle_port_update.assert_called_once_with(timestamp_ms=started_ms, id="port1", value=2)

    async def test_listen_stamps_with_previous_request_start(self, slave, mock_http_client, freezer, mocker) -> None:
        # A failed request may have lost events, so it must not move the time forward
        responses = ["e1", core_responses.Error(), "e2", "e3"]
        starts_ms = []
        handled = []

        async def fetch(*args, **kwargs) -> types.SimpleNamespace:
            if not responses:
                slave._listen_session_id = None
            starts_ms.append(int(time.time() * 1000))
            freezer.tick(10)
            return types.SimpleNamespace(error=None, code=200)

        def parse(response) -> list:
            result = responses.pop(0)
            if isinstance(result, Exception):
                raise result
            return [{"type": result}]

        async def handle_event(event, timestamp_ms) -> None:
            handled.append((event["type"], timestamp_ms))

        mock_http_client.fetch.side_effect = fetch
        mocker.patch("qtoggleserver.slaves.devices.core_responses.parse", side_effect=parse)
        mocker.patch("qtoggleserver.slaves.devices.asyncio.sleep")
        mocker.patch.object(slave, "handle_event", side_effect=handle_event)
        mocker.patch.object(slave, "_handle_offline")
        slave._online = True
        slave._listen_session_id = "session1"

        await slave._listen_loop()

        assert handled == [
            ("e1", starts_ms[0]),
            ("e2", starts_ms[0]),
            ("full-update", starts_ms[2]),
            ("e3", starts_ms[2]),
        ]

    async def test_handle_event_passes_time_to_value_events(self, slave, mocker) -> None:
        handle_value_change = mocker.patch.object(slave, "_handle_value_change")
        handle_port_update = mocker.patch.object(slave, "_handle_port_update")
        handle_port_remove = mocker.patch.object(slave, "_handle_port_remove")

        await slave.handle_event({"type": "value-change", "params": {"id": "port1", "value": 2}}, 1000)
        await slave.handle_event({"type": "port-update", "params": {"id": "port1"}}, 1000)
        await slave.handle_event({"type": "port-remove", "params": {"id": "port1"}}, 1000)

        handle_value_change.assert_called_once_with(id="port1", value=2, timestamp_ms=1000)
        handle_port_update.assert_called_once_with(id="port1", timestamp_ms=1000)
        handle_port_remove.assert_called_once_with(id="port1")

    async def test_value_change_pushes_time(self, slave, mocker) -> None:
        port = SlavePort(slave, {"id": "port1", "type": "number"})
        mocker.patch("qtoggleserver.core.ports.get", return_value=port)
        mocker.patch.object(port, "save_asap")

        await slave._handle_value_change("port1", 2, timestamp_ms=1000)

        assert await port.read_value() == 2
        assert port.get_read_value_time() == 1000

    async def test_unchanged_value_counts_as_read(self, slave, mocker) -> None:
        """A sleeping slave reports its values when it wakes up, so an unchanged value still refreshes the read."""

        port = SlavePort(slave, {"id": "port1", "type": "number", "enabled": True})
        await port.enable()
        mocker.patch("qtoggleserver.core.ports.get", return_value=port)
        mocker.patch.object(port, "save_asap")
        trigger_value_change = mocker.patch.object(port, "trigger_value_change")
        await slave._handle_value_change("port1", 2, timestamp_ms=1000)
        await core_main.read_ports(ports_to_read=[port])
        trigger_value_change.reset_mock()

        await slave._handle_value_change("port1", 2, timestamp_ms=2000)
        await core_main.read_ports(ports_to_read=[port])

        assert port._last_read_value == (2, 2000)
        trigger_value_change.assert_not_called()

    @pytest.mark.parametrize("timestamp_ms", [1000, 500])
    async def test_older_unchanged_value_ignored(self, slave, mocker, timestamp_ms) -> None:
        """An unchanged value taken earlier, e.g. in a slow listen response, must not move the read time back."""

        port = SlavePort(slave, {"id": "port1", "type": "number"})
        mocker.patch("qtoggleserver.core.ports.get", return_value=port)
        mocker.patch.object(port, "save_asap")
        await slave._handle_value_change("port1", 2, timestamp_ms=1000)
        await port.read_value()

        await slave._handle_value_change("port1", 2, timestamp_ms=timestamp_ms)

        with pytest.raises(core_ports.SkipRead):
            await port.read_value()


async def run_listen_loop(slave, mock_http_client, mocker, results: list) -> None:
    """Run the listen loop over the given parse results, one per listen request, then stop it."""

    results = list(results)

    async def fetch(*args, **kwargs) -> types.SimpleNamespace:
        if not results:
            slave._listen_session_id = None
        return types.SimpleNamespace(error=None, code=200)

    def parse(response) -> list:
        result = results.pop(0)
        if isinstance(result, Exception):
            raise result
        return result

    mock_http_client.fetch.side_effect = fetch
    mocker.patch("qtoggleserver.slaves.devices.core_responses.parse", side_effect=parse)
    mocker.patch("qtoggleserver.slaves.devices.asyncio.sleep")
    mocker.patch.dict("qtoggleserver.slaves.devices._slaves_by_name", {slave.get_name(): slave})
    slave._listen_session_id = "session1"

    await slave._listen_loop()


class TestInterceptResponse:
    @pytest.mark.parametrize("path", ["/device", "/device/", "/device?a=b"])
    async def test_admin_password_change(self, slave, mocker, path) -> None:
        """Should notice a changed password, whatever the query of the call."""

        mocker.patch.object(slave, "save")
        set_admin_password = mocker.patch.object(slave, "set_admin_password")

        await slave.intercept_response("PATCH", path, {"admin_password": "new"}, None)

        set_admin_password.assert_called_once_with("new")


class TestLastSeen:
    async def test_never_seen(self, slave) -> None:
        assert slave.to_json()["last_seen"] == 0

    async def test_persisted(self, slave, freezer) -> None:
        slave.update_last_seen()

        restored = Slave(**slave.prepare_for_save())

        assert restored.to_json()["last_seen"] == int(time.time())

    async def test_old_persisted_field_dropped(self, slave) -> None:
        data = slave.prepare_for_save()
        data.pop("last_seen")
        data["last_sync"] = 1234

        restored = Slave(**data)

        assert restored.to_json()["last_seen"] == 0
        assert "last_sync" not in restored.to_json()

    async def test_success(self, slave, mock_http_client, mocker, freezer) -> None:
        mocker.patch.object(core_responses, "parse", return_value={})
        mocker.patch.object(slave, "intercept_response")

        await slave._api_call("GET", "/device", retry_counter=None)

        assert slave.to_json()["last_seen"] == int(time.time())

    @pytest.mark.parametrize(
        "error, seen",
        [
            (core_responses.HTTPError(404, "no-such-port"), True),
            (core_responses.HTTPError(401, "authentication-required"), True),
            (core_responses.InvalidJson(), False),
            (core_responses.Timeout(), False),
            (core_responses.ConnectionRefused(), False),
        ],
    )
    async def test_errors(self, slave, mock_http_client, mocker, freezer, error, seen) -> None:
        """An error the slave answered with counts, since the slave is reachable. A failed connection doesn't."""

        mocker.patch.object(core_responses, "parse", side_effect=error)

        with pytest.raises(core_responses.Error):
            await slave._api_call("GET", "/device", retry_counter=None)

        assert slave.to_json()["last_seen"] == (int(time.time()) if seen else 0)

    @pytest.mark.parametrize(
        "error, seen", [(core_responses.HTTPError(500, "busy"), True), (core_responses.Timeout(), False)]
    )
    async def test_listen_errors(self, slave, mock_http_client, mocker, freezer, error, seen) -> None:
        mocker.patch.object(slave, "_handle_offline")

        await run_listen_loop(slave, mock_http_client, mocker, [error])

        assert slave.to_json()["last_seen"] == (int(time.time()) if seen else 0)

    async def test_ignored_when_adding(self, mock_persist_driver, mocker) -> None:
        """`PUT /devices` passes each record to `add()`, which must not restore `last_seen` from it."""

        mocker.patch.dict("qtoggleserver.slaves.devices._slaves_by_name", {}, clear=True)
        slave = await slaves_devices.add(
            "http",
            "192.168.1.3",
            80,
            "",
            listen_enabled=False,
            admin_password="",
            name="slave3",
            enabled=False,
            last_seen=1234,
        )

        assert slave.to_json()["last_seen"] == 0


class TestDeviceOnline:
    async def test_disabled_never_online(self, slave, mock_persist_driver, mocker) -> None:
        mocker.patch.object(slave, "_get_local_ports", return_value=[])
        slave._enabled = True
        slave._online = True

        await slave.disable()

        assert not slave.is_online()

    async def test_permanently_offline_never_online(self, slave, mock_persist_driver, mocker) -> None:
        start_polling = mocker.patch.object(slave, "_start_polling")
        start_listening = mocker.patch.object(slave, "_start_listening")

        await slave.enable()

        assert slave.is_permanently_offline()
        assert not slave.is_online()
        start_polling.assert_not_called()
        start_listening.assert_not_called()

    @pytest.mark.parametrize("failures, offline", [(2, False), (3, True)])
    async def test_listen_counts_failures(self, slave, mock_http_client, mocker, failures, offline) -> None:
        """A listening slave goes offline only after more than `retry_count` failed listen requests in a row."""

        mocker.patch.object(settings.slaves, "retry_count", 2)
        handle_offline = mocker.patch.object(slave, "_handle_offline")
        slave._online = True

        await run_listen_loop(slave, mock_http_client, mocker, [core_responses.Timeout()] * failures)

        assert slave.is_online() is not offline
        assert handle_offline.called is offline

    async def test_listen_failures_not_in_a_row(self, slave, mock_http_client, mocker) -> None:
        mocker.patch.object(settings.slaves, "retry_count", 1)
        mocker.patch.object(slave, "handle_event")
        handle_offline = mocker.patch.object(slave, "_handle_offline")
        slave._online = True

        await run_listen_loop(slave, mock_http_client, mocker, [core_responses.Timeout(), []] * 3)

        handle_offline.assert_not_called()

    async def test_listen_fetches_after_failure(self, slave, mock_http_client, mocker) -> None:
        """A failed listen request may lose events, so everything is fetched once after it, or until that works."""

        event = {"type": "value-change", "params": {"id": "port1", "value": 2}}
        fails = [True, False]
        handled = []

        async def handle_event(event, timestamp_ms) -> None:
            handled.append(event["type"])
            if event["type"] == "full-update" and fails.pop(0):
                raise OSError()

        mocker.patch.object(slave, "handle_event", side_effect=handle_event)
        slave._online = True

        results = [[event], core_responses.Timeout(), [event], [], [event], [], []]
        await run_listen_loop(slave, mock_http_client, mocker, results)

        assert handled == ["value-change", "value-change", "full-update", "full-update", "value-change"]

    async def test_listen_ignores_port_events_while_offline(self, slave, mock_http_client, mocker) -> None:
        # Ports may not be added yet when the first listen response arrives
        handle_event = mocker.patch.object(slave, "handle_event")
        handle_online = mocker.patch.object(slave, "_handle_online")
        events = [
            {"type": "value-change", "params": {"id": "port1", "value": 2}},
            {"type": "port-update", "params": {"id": "port1"}},
            {"type": "port-remove", "params": {"id": "port1"}},
            {"type": "device-update", "params": {}},
        ]
        slave._online = False

        await run_listen_loop(slave, mock_http_client, mocker, [events, events])

        handle_online.assert_called_once()
        assert [c.args[0]["type"] for c in handle_event.call_args_list] == [
            "device-update",
            "value-change",
            "port-update",
            "port-remove",
            "device-update",
        ]


class TestHandleEvent:
    async def test_disabled_by_event(self, slave, mock_http_client, mocker) -> None:
        """Should leave out the events that follow one which disables the slave, such as a rename to a taken name."""

        async def handle_event(event, timestamp_ms) -> None:
            slave._listen_session_id = None
            raise exceptions.DeviceAlreadyExists("slave2")

        handle_event = mocker.patch.object(slave, "handle_event", side_effect=handle_event)
        events = [{"type": "device-update", "params": {}}] * 2
        await run_listen_loop(slave, mock_http_client, mocker, [events])

        handle_event.assert_called_once()

    async def test_unhandled_type(self, slave, mocker) -> None:
        """Should ignore events that the master has no use for, without filling the log."""

        warning = mocker.patch.object(slave, "warning")

        await slave.handle_event({"type": "peripheral-update", "params": {}}, 1000)

        warning.assert_not_called()


class TestProvisioningKeptOnEvents:
    """Test that update events from a slave don't overwrite what waits to be provisioned to it."""

    @pytest.fixture
    def port(self, slave, mocker) -> SlavePort:
        port = SlavePort(slave, {"id": "port1", "type": "number", "display_name": "Old", "unit": "W"})
        mocker.patch.object(slaves_devices.core_ports, "get", return_value=port)
        mocker.patch.object(port, "update_enabled")
        mocker.patch.object(port, "trigger_update")
        mocker.patch.object(port, "save_asap")
        return port

    async def test_port_update_keeps_provisioning_attr(self, slave, port) -> None:
        port._provisioning.add("display_name")
        port._cached_attrs["display_name"] = "Mine"

        await slave._handle_port_update(
            timestamp_ms=0, id="port1", type="number", display_name="Theirs", unit="kW", value=1
        )

        assert port.get_provisioning_attrs() == {"display_name": "Mine"}
        assert port.get_cached_attr("unit") == "kW"
        assert port.get_last_remote_value() == 1

    async def test_port_update_keeps_provisioning_value(self, slave, port) -> None:
        port._provisioning.add("value")
        port._cached_value = 5

        await slave._handle_port_update(timestamp_ms=0, id="port1", type="number", value=1)

        assert port.get_provisioning_value() == 5
        assert port.get_last_remote_value() == 5

    async def test_device_update_keeps_provisioning_attr(self, slave, mocker) -> None:
        mocker.patch.object(slave, "trigger_update")
        mocker.patch.object(slave, "save")
        slave._cached_attrs = {"name": "slave1", "display_name": "Mine", "version": "1"}
        slave._provisioning_attrs = {"display_name"}

        await slave._handle_device_update(name="slave1", display_name="Theirs", version="2")

        assert slave.get_provisioning_attrs() == {"display_name": "Mine"}
        assert slave.get_cached_attr("version") == "2"

    async def test_fetch_device_keeps_provisioning_attr(self, slave, mocker) -> None:
        mocker.patch.object(
            slave, "api_call", return_value={"name": "slave1", "display_name": "Theirs", "version": "2"}
        )
        slave._name = "slave1"
        slave._cached_attrs = {"name": "slave1", "display_name": "Mine", "version": "1"}
        slave._provisioning_attrs = {"display_name"}

        await slave.fetch_and_update_device()

        assert slave.get_provisioning_attrs() == {"display_name": "Mine"}
        assert slave.get_cached_attr("version") == "2"


class TestHandleOnline:
    """Test the port-update events Slave._handle_online() sends."""

    @pytest.fixture
    def port(self, slave, mocker):
        port = mocker.MagicMock()
        port.is_enabled.return_value = True
        port.trigger_update = mocker.AsyncMock()
        for name in (
            "apply_provisioning",
            "fetch_and_update_device",
            "fetch_and_update_ports",
            "trigger_update",
            "save",
        ):
            mocker.patch.object(slave, name, mocker.AsyncMock())
        mocker.patch.object(slave, "_get_local_ports", return_value=[port])

        return port

    async def test_no_port_update_without_polling(self, slave, port) -> None:
        """Test that ports get no extra port-update when fetching them already sent one."""
        await slave._handle_online()
        slave.fetch_and_update_ports.assert_awaited_once()
        port.trigger_update.assert_not_awaited()

    async def test_port_update_with_polling(self, slave, port) -> None:
        """Test that ports get a port-update when polling, since nothing was fetched."""
        slave._poll_interval = 5
        await slave._handle_online()
        slave.fetch_and_update_ports.assert_not_awaited()
        port.trigger_update.assert_awaited_once()


class TestHandlePortRemove:
    @pytest.mark.parametrize(
        ("params", "persisted_data"),
        [
            ({"id": "port1"}, False),
            ({"id": "port1", "permanent": True}, True),
            ({"id": "port1", "permanent": False}, False),
        ],
    )
    async def test_keeps_data_unless_permanent(self, slave, mocker, params, persisted_data) -> None:
        port = SlavePort(slave, {"id": "port1", "type": "number"})
        mocker.patch("qtoggleserver.core.ports.get", return_value=port)
        spy_remove = mocker.patch.object(port, "remove")

        await slave.handle_event({"type": "port-remove", "params": params}, 1000)

        spy_remove.assert_called_once_with(persisted_data=persisted_data)


class TestSensitiveAttrs:
    async def test_hidden(self, slave):
        """Should hide the sensitive attributes that older slaves show, and the additional ones."""

        slave._cached_attrs = {
            "name": "slave1",
            "wifi_key": "secret",
            "token": "secret",
            "definitions": {"token": {"type": "string", "sensitive": True}},
        }
        expected = slave._cached_attrs | {"wifi_key": "set", "token": "set"}
        assert slave.get_cached_attrs() == expected
        assert slave.to_json()["attrs"] == expected
        assert slave.prepare_for_save()["attrs"]["wifi_key"] == "secret"

    async def test_overridden(self, slave):
        """Should hide a standard sensitive attribute whose definition the slave overrides without saying so again."""

        definition = {"type": "string", "description": "Key", "modifiable": True, "group": "Radio"}
        slave._cached_attrs = {"wifi_key": "secret", "definitions": {"wifi_key": definition}}
        assert slave.get_cached_attrs()["wifi_key"] == "set"

        slave._cached_attrs["definitions"]["wifi_key"] = definition | {"sensitive": False}
        assert slave.get_cached_attrs()["wifi_key"] == "secret"

    async def test_offline(self, slave, mocker):
        """Should hide a value that waits for the slave to come back, but still provision the actual one."""

        mocker.patch.object(slave, "trigger_update")
        mocker.patch.object(slave, "save")
        await slave.intercept_request("PATCH", "/device", {"wifi_key": "secret"}, None)
        assert await slave.intercept_request("GET", "/device", None, None) == (True, {"wifi_key": "set"})
        assert slave.get_provisioning_attrs() == {"wifi_key": "secret"}
