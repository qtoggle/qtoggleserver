import asyncio
import time

import pytest

from qtoggleserver.conf import settings
from qtoggleserver.core import api as core_api
from qtoggleserver.core import main as core_main
from qtoggleserver.core import ports as core_ports
from qtoggleserver.core import responses as core_responses
from qtoggleserver.core.api.funcs import ports as core_api_ports
from qtoggleserver.slaves.devices import Slave
from qtoggleserver.slaves.ports import SlavePort


@pytest.fixture
async def slave(mocker) -> Slave:
    s = Slave(
        name="slave1",
        scheme="http",
        host="192.168.1.2",
        port=80,
        path="",
        admin_password="",
    )
    mocker.patch.object(s, "is_online", return_value=True)

    return s


@pytest.fixture
async def slave_port(slave) -> SlavePort:
    return SlavePort(slave, {"id": "port1", "type": "number"})


class TestWriteValueErrorCompat:
    """Test that SlavePort.write_value() accepts both the new (500) and legacy (502/504) status codes a slave may
    use for port-error/port-timeout."""

    @pytest.mark.parametrize("status", [500, 502])
    async def test_port_error(self, slave, slave_port, mocker, status) -> None:
        mocker.patch.object(
            slave, "api_call", side_effect=core_responses.HTTPError(status, "port-error", message="boom")
        )

        with pytest.raises(core_ports.PortError) as exc_info:
            await slave_port.write_value(100)
        assert str(exc_info.value) == "boom"

    @pytest.mark.parametrize("status", [500, 504])
    async def test_port_timeout(self, slave, slave_port, mocker, status) -> None:
        mocker.patch.object(slave, "api_call", side_effect=core_responses.HTTPError(status, "port-timeout"))

        with pytest.raises(core_ports.PortTimeout):
            await slave_port.write_value(100)


class TestOnlineAttr:
    """Test the `online` attribute of a slave port, which is derived from both the local enabled state and the value
    reported by the slave device."""

    @pytest.fixture
    async def slave_port(self, slave) -> SlavePort:
        # Devices may send the attribute with a null value, as qToggle marks it optional
        return SlavePort(slave, {"id": "port1", "type": "boolean", "enabled": True, "online": None})

    async def test_null_online_means_online(self, slave_port) -> None:
        await slave_port.enable()

        assert await slave_port.get_attr("online") is True

    async def test_online_refreshed_after_enable(self, slave_port) -> None:
        # Reading the attribute while the port is still disabled used to cache a false that enabling never cleared
        assert await slave_port.get_attr("online") is False

        await slave_port.enable()

        assert await slave_port.get_attr("online") is True
        assert (await slave_port.to_json())["online"] is True

    async def test_online_refreshed_after_disable(self, slave_port) -> None:
        await slave_port.enable()
        assert await slave_port.get_attr("online") is True

        await slave_port.disable()

        assert await slave_port.get_attr("online") is False

    @pytest.mark.parametrize("sync", [{"poll_interval": 10}, {"listen_enabled": True}])
    async def test_offline_with_slave(self, sync, mocker) -> None:
        slave = Slave(name="slave1", scheme="http", host="192.168.1.2", port=80, path="", admin_password="", **sync)
        port = SlavePort(slave, {"id": "port1", "type": "boolean", "enabled": True})
        await port.enable()
        mocker.patch.object(slave, "is_online", return_value=False)
        port.invalidate_attrs()

        assert await port.get_attr("online") is False

    async def test_permanently_offline_follows_slave(self, slave, slave_port, mocker) -> None:
        """A permanently offline slave is never online, so its ports show what it last reported."""

        await slave_port.enable()
        mocker.patch.object(slave, "is_online", return_value=False)
        slave_port.invalidate_attrs()

        assert await slave_port.get_attr("online") is True

    async def test_offline_reported_by_slave(self, slave_port) -> None:
        await slave_port.enable()
        slave_port.update_cached_attrs({"id": "port1", "type": "boolean", "enabled": True, "online": False}, 0)

        assert await slave_port.get_attr("online") is False


class TestReadValueTime:
    """Test that a value received from the slave keeps the time it was taken, since it waits in a queue until the
    next read."""

    async def test_no_time_before_read(self, slave_port) -> None:
        assert slave_port.get_read_value_time() is None

    async def test_read_reports_value_time(self, slave_port) -> None:
        slave_port.push_remote_value(5, 1000)
        slave_port.push_remote_value(6, 2000)

        assert await slave_port.read_value() == 5
        assert slave_port.get_read_value_time() == 1000
        assert await slave_port.read_value() == 6
        assert slave_port.get_read_value_time() == 2000

    async def test_update_cached_attrs_value_time(self, slave_port) -> None:
        slave_port.update_cached_attrs({"id": "port1", "type": "number", "value": 5}, 1000)

        assert await slave_port.read_value() == 5
        assert slave_port.get_read_value_time() == 1000

    async def test_update_cached_attrs_type(self, slave) -> None:
        """Test that a port created without its type, as from persisted data, takes it from later attributes."""
        port = SlavePort(slave, {"id": "port1"})
        assert port.get_type() == core_ports.TYPE_BOOLEAN
        assert (await port.get_value_schema())["type"] == "boolean"

        port.update_cached_attrs({"id": "port1", "type": "number", "integer": True, "min": 0, "max": 4}, 1000)

        assert port.get_type() == core_ports.TYPE_NUMBER
        assert port.is_integer()
        assert await port.get_value_schema() == {"type": "integer", "minimum": 0, "maximum": 4}

    async def test_new_port_value_time(self, slave, freezer) -> None:
        now_ms = int(time.time() * 1000)
        port = SlavePort(slave, {"id": "port1", "type": "number", "value": 5})
        freezer.tick(10)

        assert await port.read_value() == 5
        assert port.get_read_value_time() == now_ms

    async def test_enable_stamps_with_request_start(self, slave, slave_port, freezer, mocker) -> None:
        started_ms = int(time.time() * 1000)

        async def api_call(*args, **kwargs) -> int:
            freezer.tick(10)
            return 5

        mocker.patch.object(slave, "is_ready", return_value=True)
        mocker.patch.object(slave, "api_call", side_effect=api_call)

        await slave_port.handle_enable()

        assert await slave_port.read_value() == 5
        assert slave_port.get_read_value_time() == started_ms

    async def test_value_taken_before_write_loses(self, slave, freezer, mocker) -> None:
        port = SlavePort(slave, {"id": "port1", "type": "number", "writable": True})
        await port.enable()
        mocker.patch.object(slave, "api_call")
        taken_ms = int(time.time() * 1000)
        port.push_remote_value(3, taken_ms)

        freezer.tick(1)
        await port.transform_and_write_value(5)

        freezer.tick(1)
        await core_main.read_ports(ports_to_read=[port])

        assert port.get_last_value() == 5
        assert port._last_read_value == (3, taken_ms)


class TestPersistedValueTime:
    """Test that a permanently offline slave's port value keeps the time it was taken across restarts."""

    @pytest.fixture
    async def slave_port(self, slave) -> SlavePort:
        return SlavePort(slave, {"id": "port1", "type": "number", "enabled": True})

    async def test_round_trip(self, slave, slave_port, freezer) -> None:
        slave_port.push_remote_value(5, 1000)
        await slave_port.read_value()
        data = await slave_port.to_persisted()
        assert data["value_timestamp"] == 1000

        freezer.tick(3600)
        port = SlavePort(slave, {"id": "port1", "type": "number"})
        await port.from_persisted(data)
        await core_main.read_ports(ports_to_read=[port])

        assert port._last_read_value == (5, 1000)

    async def test_missing_time_is_oldest(self, slave, slave_port) -> None:
        slave_port.push_remote_value(5, 1000)
        await slave_port.read_value()
        data = await slave_port.to_persisted()
        del data["value_timestamp"]

        port = SlavePort(slave, {"id": "port1", "type": "number"})
        await port.from_persisted(data)
        await core_main.read_ports(ports_to_read=[port])

        assert port._last_read_value == (5, 0)


class TestLastReadAttr:
    """Test that `last_read` comes from the slave, and never from the master's own reads."""

    async def test_reported_by_slave(self, slave) -> None:
        port = SlavePort(slave, {"id": "port1", "type": "number", "enabled": True, "last_read": 1234})

        assert (await port.get_attrs())["last_read"] == 1234

    async def test_follows_slave_updates(self, slave) -> None:
        port = SlavePort(slave, {"id": "port1", "type": "number", "enabled": True, "last_read": 1234})
        await port.get_attrs()

        port.update_cached_attrs({"id": "port1", "type": "number", "enabled": True, "last_read": 2345}, 0)

        assert (await port.get_attrs())["last_read"] == 2345

    async def test_not_filled_in_by_master(self, slave) -> None:
        port = SlavePort(slave, {"id": "port1", "type": "number", "enabled": True})
        await port.enable()
        port.push_remote_value(5, 1000)
        await core_main.read_ports(ports_to_read=[port])

        assert port.get_last_read_value() == 5
        assert "last_read" not in await port.get_attrs()


class TestRemoteExpires:
    """Test that `expires` lives on the slave, like any other attribute the master doesn't keep."""

    @pytest.fixture
    async def slave_port(self, slave) -> SlavePort:
        return SlavePort(slave, {"id": "port1", "type": "number", "enabled": True, "expires": 30})

    async def test_reported_by_slave(self, slave_port) -> None:
        assert (await slave_port.get_attrs())["expires"] == 30

    async def test_hidden_when_not_reported(self, slave) -> None:
        port = SlavePort(slave, {"id": "port1", "type": "number", "enabled": True})

        assert "expires" not in await port.get_attrdefs()
        assert "last_read" not in await port.get_attrdefs()
        with pytest.raises(core_api.APIError) as exc_info:
            await core_api_ports.set_port_attrs(port, {"expires": 60}, ignore_extra_attrs=False)
        assert exc_info.value.code == "no-such-attribute"

    async def test_forwarded_to_slave(self, slave, slave_port, mocker) -> None:
        api_call = mocker.patch.object(slave, "api_call")

        await core_api_ports.set_port_attrs(slave_port, {"expires": 60}, ignore_extra_attrs=False)

        api_call.assert_called_once_with("PATCH", "/ports/port1", {"expires": 60}, timeout=mocker.ANY)

    async def test_provisioned_when_offline(self, slave, slave_port, mocker) -> None:
        mocker.patch.object(slave, "is_online", return_value=False)
        mocker.patch.object(slave_port, "trigger_update")

        await core_api_ports.set_port_attrs(slave_port, {"expires": 60}, ignore_extra_attrs=False)

        assert slave_port.get_provisioning_attrs() == {"expires": 60}

    @pytest.mark.parametrize("sync", [{"poll_interval": 10}, {"listen_enabled": True}])
    async def test_not_applied_by_master(self, sync, freezer, mocker) -> None:
        """The slave applies `expires` itself, so the master's own read time must not make the port expire."""

        slave = Slave(name="slave1", scheme="http", host="192.168.1.2", port=80, path="", admin_password="", **sync)
        mocker.patch.object(slave, "is_online", return_value=True)
        port = SlavePort(slave, {"id": "port1", "type": "number", "enabled": True, "expires": 10})
        await port.enable()
        port.push_remote_value(5, int(time.time() * 1000))
        await core_main.read_ports(ports_to_read=[port])

        freezer.tick(60)

        assert port._expire_timer is None
        assert await port.get_attr("online") is True

    async def test_not_persisted_on_master(self, slave_port) -> None:
        data = await slave_port.to_persisted()

        assert "expires" not in data
        assert "last_sync" not in data


class TestPermanentlyOfflineExpires:
    """A permanently offline slave can't apply `expires` while it sleeps, so the master applies it to its own reads."""

    @pytest.fixture
    async def slave_port(self, slave, mock_persist_driver, mocker) -> SlavePort:
        mocker.patch("asyncio.Lock")
        port = await core_ports.load_one(
            SlavePort, {"slave": slave, "attrs": {"id": "port1", "type": "number", "enabled": True, "expires": 10}}
        )
        await port.enable()
        yield port
        await port.remove(persisted_data=False)

    @staticmethod
    async def run_timers() -> None:
        for _ in range(3):
            await asyncio.sleep(0)

    @staticmethod
    async def receive(port: SlavePort, value: int = 5, expires: int = 10) -> None:
        """Receive the port from the slave, like a wake-up fetch does, and read it."""

        attrs = {"id": "port1", "type": "number", "enabled": True, "expires": expires, "value": value}
        port.update_cached_attrs(attrs, int(time.time() * 1000))
        await core_main.read_ports(ports_to_read=[port])

    @staticmethod
    def timer_delay(port: SlavePort) -> float:
        return port._expire_timer.when() - asyncio.get_running_loop().time()

    async def test_expires_on_master(self, slave_port, freezer, mocker) -> None:
        await self.receive(slave_port)
        assert await slave_port.get_attr("online") is True
        trigger_update = mocker.spy(slave_port, "trigger_update")

        freezer.tick(11)
        await self.run_timers()

        assert await slave_port.get_attr("online") is False
        trigger_update.assert_called_once()

    async def test_wake_up_refreshes(self, slave_port, freezer) -> None:
        """Every wake-up fetch counts as a read, even when the value didn't change."""

        await self.receive(slave_port)
        freezer.tick(8)
        await self.receive(slave_port)
        freezer.tick(8)
        await self.run_timers()

        assert await slave_port.get_attr("online") is True

    async def test_no_expires(self, slave_port, freezer) -> None:
        await self.receive(slave_port, expires=0)
        freezer.tick(3600)
        await self.run_timers()

        assert await slave_port.get_attr("online") is True
        assert slave_port._expire_timer is None

    async def test_expires_change_rearms(self, slave_port) -> None:
        await self.receive(slave_port)
        await self.receive(slave_port, expires=60)

        assert self.timer_delay(slave_port) == pytest.approx(60, abs=0.01)

    async def test_set_while_asleep(self, slave, slave_port, mocker) -> None:
        """A new `expires` waits for the slave to wake up, but the master applies it right away."""

        mocker.patch.object(slave, "is_online", return_value=False)
        await self.receive(slave_port)

        await core_api_ports.set_port_attrs(slave_port, {"expires": 30}, ignore_extra_attrs=False)

        assert slave_port.get_provisioning_attrs() == {"expires": 30}
        assert self.timer_delay(slave_port) == pytest.approx(30, abs=0.01)

    async def test_polling_turns_it_off(self, slave, slave_port, freezer, mocker) -> None:
        await self.receive(slave_port)
        mocker.patch.object(slave, "is_online", return_value=False)
        trigger_update = mocker.spy(slave_port, "trigger_update")

        slave.set_poll_interval(10)
        await self.run_timers()

        assert slave_port._expire_timer is None
        assert await slave_port.get_attr("online") is False  # not reached by any poll yet
        trigger_update.assert_called_once()

        freezer.tick(60)
        slave.set_poll_interval(0)
        await self.run_timers()

        assert slave_port.is_expired()
        assert await slave_port.get_attr("online") is False

    async def test_listening_turns_it_off(self, slave, slave_port, mocker) -> None:
        await self.receive(slave_port)
        mocker.patch.object(slave, "_start_listening")
        mocker.patch.object(slave, "_stop_listening")

        slave.enable_listen()
        assert slave_port._expire_timer is None

        slave.disable_listen()
        assert self.timer_delay(slave_port) == pytest.approx(10, abs=0.01)

    @pytest.mark.parametrize("age, online", [(60, False), (4, True)])
    async def test_restart(self, slave, slave_port, freezer, mocker, age, online) -> None:
        """After a restart, the restored value counts as read at the time the slave took it."""

        await self.receive(slave_port)
        data = await slave_port.to_persisted()
        await slave_port.remove(persisted_data=False)
        freezer.tick(age)
        mocker.patch("qtoggleserver.persist.get", return_value=data)

        port = await core_ports.load_one(SlavePort, {"slave": slave, "attrs": {"id": "port1"}})
        try:
            assert port.is_enabled()
            assert await port.get_attr("online") is online
        finally:
            await port.remove(persisted_data=False)


class TestLegacyPersistedAttr:
    """Test the `persisted` attribute that slaves on qToggle API < 1.3 still report."""

    @pytest.fixture
    async def slave_port(self, slave) -> SlavePort:
        return SlavePort(slave, {"id": "port1", "type": "boolean", "enabled": True, "persisted": False})

    async def test_defined_when_reported(self, slave_port) -> None:
        attrdefs = await slave_port.get_attrdefs()

        assert attrdefs["persisted"]["type"] == "boolean"
        assert attrdefs["persisted"]["modifiable"] is True

    async def test_exposed_with_definition(self, slave_port) -> None:
        port_json = await slave_port.to_json()

        assert port_json["persisted"] is False
        assert port_json["definitions"]["persisted"]["type"] == "boolean"

    async def test_not_defined_when_not_reported(self, slave) -> None:
        slave_port = SlavePort(slave, {"id": "port1", "type": "boolean"})

        assert "persisted" not in await slave_port.get_attrdefs()
        assert "persisted" not in await slave_port.to_json()

    async def test_placed_in_general(self, slave_port) -> None:
        attrdef = (await slave_port.to_json())["definitions"]["persisted"]

        assert attrdef["group"] == "General"
        assert attrdef["order"] == 220

    async def test_slave_definition_wins(self, slave) -> None:
        attrdef = {"type": "boolean", "modifiable": False}
        slave_port = SlavePort(
            slave,
            {
                "id": "port1",
                "type": "boolean",
                "persisted": True,
                "definitions": {
                    "persisted": attrdef,
                },
            },
        )

        assert (await slave_port.get_attrdefs())["persisted"] == attrdef

    async def test_patch_forwarded_to_slave(self, slave, slave_port, mocker) -> None:
        api_call = mocker.patch.object(slave, "api_call")

        await core_api_ports.set_port_attrs(slave_port, {"persisted": True}, ignore_extra_attrs=False)

        api_call.assert_called_once_with("PATCH", "/ports/port1", {"persisted": True}, timeout=mocker.ANY)

    async def test_patch_provisioned_when_offline(self, slave, slave_port, mocker) -> None:
        mocker.patch.object(slave, "is_online", return_value=False)
        mocker.patch.object(slave_port, "trigger_update")

        await core_api_ports.set_port_attrs(slave_port, {"persisted": True}, ignore_extra_attrs=False)

        assert slave_port.get_provisioning_attrs() == {"persisted": True}

    async def test_provisioned_value_shown(self, slave, slave_port, mocker) -> None:
        """The attributes must show the value marked for provisioning, not the one cached before it."""

        mocker.patch.object(slave, "is_online", return_value=False)
        mocker.patch.object(slave_port, "trigger_update")
        assert (await slave_port.get_attrs())["persisted"] is False

        await core_api_ports.set_port_attrs(slave_port, {"persisted": True}, ignore_extra_attrs=False)

        assert (await slave_port.get_attrs())["persisted"] is True


class TestDeviceExpression:
    """Test the `device_expression` attribute, which proxies the slave port's own expression."""

    @pytest.fixture
    async def slave_port(self, slave) -> SlavePort:
        return SlavePort(slave, {"id": "port1", "type": "number", "writable": True, "expression": ""})

    async def test_long_expression_forwarded(self, slave, slave_port, mocker) -> None:
        """Test that the master leaves the expression length limit to the slave."""

        api_call = mocker.patch.object(slave, "api_call")
        expression = "ADD(" + ", ".join(["1"] * 5000) + ")"  # about 15000 characters

        await core_api_ports.set_port_attrs(slave_port, {"device_expression": expression}, ignore_extra_attrs=False)

        api_call.assert_called_once_with("PATCH", "/ports/port1", {"expression": expression}, timeout=mocker.ANY)


class TestSlaveWriteRetries:
    """Test that the master passes the slave's write retry and enforce settings through, and applies none itself, for
    slaves that report them."""

    @pytest.fixture
    async def slave_port(self, slave) -> SlavePort:
        return SlavePort(
            slave,
            {
                "id": "port1",
                "type": "number",
                "writable": True,
                "write_retry_count": 3,
                "write_retry_interval": 2000,
                "enforce_value": True,
            },
        )

    async def test_attrs_from_slave(self, slave_port) -> None:
        attrs = await slave_port.get_attrs()

        assert attrs["write_retry_count"] == 3
        assert attrs["write_retry_interval"] == 2000
        assert attrs["enforce_value"] is True

    async def test_set_forwarded_to_slave(self, slave, slave_port, mocker) -> None:
        api_call = mocker.patch.object(slave, "api_call")

        await core_api_ports.set_port_attrs(slave_port, {"write_retry_count": 5}, ignore_extra_attrs=False)

        api_call.assert_called_once_with("PATCH", "/ports/port1", {"write_retry_count": 5}, timeout=mocker.ANY)
        assert slave_port._write_retry_count == 0

    async def test_interval_hidden_when_not_reported(self, slave) -> None:
        port = SlavePort(slave, {"id": "port1", "type": "number", "writable": True, "write_retry_count": 3})

        attrdefs = await port.get_attrdefs()

        assert "write_retry_count" in attrdefs
        assert "write_retry_interval" not in attrdefs

    async def test_no_enforce(self, slave_port, mocker) -> None:
        slave_port._enforce_value = True
        slave_port._last_written_value = 5, 1000
        push_write = mocker.patch.object(slave_port, "push_write")

        slave_port.maybe_enforce_value(3)

        push_write.assert_not_called()

    async def test_no_retry(self, slave, slave_port, mocker) -> None:
        await slave_port.enable()
        slave_port._write_retry_count = 3
        api_call = mocker.patch.object(slave, "api_call", side_effect=core_responses.HTTPError(500, "port-error"))

        with pytest.raises(core_ports.PortError):
            await slave_port.transform_and_write_value(5)

        api_call.assert_called_once()

    async def test_write_waits_for_retries(self, slave, slave_port, mocker) -> None:
        api_call = mocker.patch.object(slave, "api_call")

        await slave_port.write_value(5)

        api_call.assert_called_once_with("PATCH", "/ports/port1/value", 5, timeout=settings.slaves.long_timeout + 6)


class TestMasterWriteRetries:
    """Test that the master keeps and applies its own write retry and enforce settings for slaves that don't report
    them."""

    @pytest.fixture
    async def slave_port(self, slave) -> SlavePort:
        return SlavePort(slave, {"id": "port1", "type": "number", "writable": True})

    async def test_attrs_on_master(self, slave_port) -> None:
        attrs = await slave_port.get_attrs()

        assert attrs["write_retry_count"] == 0
        assert attrs["write_retry_interval"] == 1000
        assert attrs["enforce_value"] is False

    async def test_hidden_when_not_writable(self, slave) -> None:
        port = SlavePort(slave, {"id": "port1", "type": "number", "writable": False})

        attrs = await port.get_attrs()

        assert "write_retry_count" not in attrs
        assert "enforce_value" not in attrs

    async def test_set_kept_on_master(self, slave, slave_port, mocker) -> None:
        api_call = mocker.patch.object(slave, "api_call")

        await core_api_ports.set_port_attrs(
            slave_port, {"write_retry_count": 2, "enforce_value": True}, ignore_extra_attrs=False
        )

        api_call.assert_not_called()
        assert slave_port._write_retry_count == 2
        assert slave_port._enforce_value is True

    async def test_retry(self, slave, slave_port, mocker) -> None:
        await slave_port.enable()
        slave_port._write_retry_count = 2
        slave_port._write_retry_interval = 0
        api_call = mocker.patch.object(slave, "api_call", side_effect=core_responses.HTTPError(500, "port-error"))

        with pytest.raises(core_ports.PortError):
            await slave_port.transform_and_write_value(5)

        assert api_call.call_count == 3

    async def test_enforce(self, slave_port, mocker) -> None:
        slave_port._enforce_value = True
        slave_port._last_written_value = 5, 1000
        push_write = mocker.patch.object(slave_port, "push_write")

        slave_port.maybe_enforce_value(3)

        push_write.assert_called_once_with(5)

    async def test_write_timeout(self, slave, slave_port, mocker) -> None:
        api_call = mocker.patch.object(slave, "api_call")

        await slave_port.write_value(5)

        api_call.assert_called_once_with("PATCH", "/ports/port1/value", 5, timeout=settings.slaves.long_timeout)

    async def test_persisted(self, slave, slave_port) -> None:
        slave_port._write_retry_count = 2
        slave_port._write_retry_interval = 500
        slave_port._enforce_value = True
        data = await slave_port.to_persisted()

        port = SlavePort(slave, {"id": "port1", "type": "number", "writable": True})
        await port.from_persisted(data)

        assert port._write_retry_count == 2
        assert port._write_retry_interval == 500
        assert port._enforce_value is True


class TestHandOverToSlave:
    """Test that the master sends its own settings to a slave that starts applying them itself."""

    @pytest.fixture
    async def slave_port(self, slave) -> SlavePort:
        port = SlavePort(slave, {"id": "port1", "type": "number", "writable": True})
        port._write_retry_count = 2
        port._write_retry_interval = 500
        port._enforce_value = True

        return port

    async def test_sent_to_slave(self, slave, slave_port, mocker) -> None:
        api_call = mocker.patch.object(slave, "api_call")
        mocker.patch.object(slave_port, "save_asap")

        slave_port.update_cached_attrs(
            {
                "id": "port1",
                "writable": True,
                "write_retry_count": 0,
                "write_retry_interval": 1000,
                "enforce_value": False,
            },
            0,
        )
        await slave_port._hand_over_task

        sent = {}
        for call in api_call.call_args_list:
            sent |= call.args[2]
        assert sent == {"write_retry_count": 2, "write_retry_interval": 500, "enforce_value": True}
        assert slave_port._write_retry_count == 0
        assert slave_port._enforce_value is False

    async def test_provisioned_when_offline(self, slave, slave_port, mocker) -> None:
        mocker.patch.object(slave, "is_online", return_value=False)
        mocker.patch.object(slave_port, "trigger_update")
        mocker.patch.object(slave_port, "save_asap")

        slave_port.update_cached_attrs({"id": "port1", "writable": True, "enforce_value": False}, 0)
        await slave_port._hand_over_task

        assert slave_port.get_provisioning_attrs() == {"enforce_value": True}
        # Retries stay on the master, since the slave doesn't report them
        assert slave_port._write_retry_count == 2

    async def test_provisioned_when_sending_fails(self, slave, slave_port, mocker) -> None:
        mocker.patch.object(slave, "api_call", side_effect=core_responses.HTTPError(500, "error"))
        mocker.patch.object(slave_port, "save_asap")

        slave_port.update_cached_attrs({"id": "port1", "writable": True, "enforce_value": False}, 0)
        await slave_port._hand_over_task

        assert slave_port.get_provisioning_attrs() == {"enforce_value": True}
        assert await slave_port.get_attr("enforce_value") is True

    async def test_defaults_not_sent(self, slave, mocker) -> None:
        port = SlavePort(slave, {"id": "port1", "type": "number", "writable": True})
        api_call = mocker.patch.object(slave, "api_call")

        port.update_cached_attrs({"id": "port1", "writable": True, "write_retry_count": 0, "enforce_value": False}, 0)

        assert port._hand_over_task is None
        api_call.assert_not_called()


class TestDoubledAttrdefs:
    """Test the definitions of the slave's own copies of `expression`, `history_interval` and `history_retention`,
    which the master shows as `device_<name>`, `device_device_<name>`, and so on."""

    @pytest.fixture
    async def slave_port(self, slave) -> SlavePort:
        return SlavePort(
            slave,
            {
                "id": "port1",
                "type": "number",
                "expression": "",
                "device_expression": "",
                "history_interval": 0,
                "definitions": {
                    # A slave that is itself a master names its slave's copy like this
                    "device_expression": {"type": "string", "modifiable": True, "display_name": "Device Expression"},
                },
            },
        )

    async def test_sent_in_definitions(self, slave_port) -> None:
        definitions = (await slave_port.to_json())["definitions"]

        assert definitions["device_expression"]["display_name"] == "Device Expression"
        assert definitions["device_expression"]["group"] == "Expressions"
        assert definitions["device_expression"]["order"] == 430
        assert definitions["device_history_interval"]["display_name"] == "Device History Sampling Interval"
        assert definitions["device_history_interval"]["group"] == "History"
        assert definitions["device_history_interval"]["order"] == 620

    async def test_deeper_copies_numbered(self, slave_port) -> None:
        definitions = (await slave_port.to_json())["definitions"]

        assert definitions["device_device_expression"]["display_name"] == "Device(2) Expression"
        assert definitions["device_device_expression"]["order"] == 431

    async def test_only_reported_attrs(self, slave_port) -> None:
        attrdefs = await slave_port.get_attrdefs()

        assert "device_history_retention" not in attrdefs
        assert "device_device_device_expression" not in attrdefs
        assert "device_device_history_interval" not in attrdefs

    async def test_validated(self, slave_port) -> None:
        schema = await slave_port.get_schema()

        assert schema["properties"]["device_history_interval"]["minimum"] == -1
        assert "group" not in schema["properties"]["device_history_interval"]


class TestDoubledAttrs:
    """Test that `device_<name>` attributes read and write the slave's `<name>`, one `device_` less each time, while
    the master keeps its own `<name>`."""

    @pytest.fixture
    async def slave_port(self, slave, mocker) -> SlavePort:
        # The master shows its own history attributes only with history on
        mocker.patch("qtoggleserver.core.history.is_enabled", return_value=True)

        return SlavePort(
            slave,
            {
                "id": "port1",
                "type": "number",
                "enabled": True,
                "writable": True,
                "expression": "ADD(1, 2)",
                "device_expression": "ADD(3, 4)",
                "history_interval": 60,
                "history_retention": 3600,
            },
        )

    async def test_read_from_slave(self, slave_port) -> None:
        attrs = await slave_port.get_attrs()

        assert attrs["device_expression"] == "ADD(1, 2)"
        assert attrs["device_device_expression"] == "ADD(3, 4)"
        assert attrs["device_history_interval"] == 60
        assert attrs["device_history_retention"] == 3600

    async def test_master_keeps_own(self, slave_port) -> None:
        attrs = await slave_port.get_attrs()

        assert attrs["expression"] == ""
        assert attrs["history_interval"] == 0

    @pytest.mark.parametrize(
        ("name", "value", "remote_name"),
        [
            ("device_expression", "ADD(5, 6)", "expression"),
            ("device_device_expression", "ADD(5, 6)", "device_expression"),
            ("device_history_interval", 30, "history_interval"),
            ("device_history_retention", 7200, "history_retention"),
        ],
    )
    async def test_written_to_slave(self, slave, slave_port, mocker, name, value, remote_name) -> None:
        api_call = mocker.patch.object(slave, "api_call")

        await core_api_ports.set_port_attrs(slave_port, {name: value}, ignore_extra_attrs=False)

        api_call.assert_called_once_with("PATCH", "/ports/port1", {remote_name: value}, timeout=mocker.ANY)

    async def test_master_writes_own(self, slave, slave_port, mocker) -> None:
        api_call = mocker.patch.object(slave, "api_call")

        await core_api_ports.set_port_attrs(slave_port, {"history_interval": 30}, ignore_extra_attrs=False)

        api_call.assert_not_called()
        assert await slave_port.get_attr("history_interval") == 30

    async def test_provisioned_when_offline(self, slave, slave_port, mocker) -> None:
        mocker.patch.object(slave, "is_online", return_value=False)
        mocker.patch.object(slave_port, "trigger_update")

        await core_api_ports.set_port_attrs(slave_port, {"device_expression": "ADD(5, 6)"}, ignore_extra_attrs=False)

        assert slave_port.get_provisioning_attrs() == {"expression": "ADD(5, 6)"}

    async def test_out_of_range_rejected(self, slave, slave_port, mocker) -> None:
        api_call = mocker.patch.object(slave, "api_call")

        with pytest.raises(core_api.APIError) as exc_info:
            await core_api_ports.set_port_attrs(slave_port, {"device_history_interval": -2}, ignore_extra_attrs=False)

        assert exc_info.value.code == "invalid-field"
        assert exc_info.value.params["field"] == "device_history_interval"
        api_call.assert_not_called()

    async def test_unreported_rejected(self, slave, slave_port, mocker) -> None:
        api_call = mocker.patch.object(slave, "api_call")

        with pytest.raises(core_api.APIError) as exc_info:
            await core_api_ports.set_port_attrs(
                slave_port, {"device_device_history_interval": 30}, ignore_extra_attrs=False
            )

        assert exc_info.value.code == "no-such-attribute"
        api_call.assert_not_called()
