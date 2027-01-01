import time

from datetime import datetime, timedelta
from unittest.mock import MagicMock

import pytest

from qtoggleserver.core import events as core_events
from qtoggleserver.core import main as core_main
from qtoggleserver.core import ports as core_ports
from qtoggleserver.core.expressions import DEP_ASAP, DEP_DAY, DEP_HOUR, DEP_MINUTE, DEP_MONTH, DEP_SECOND, DEP_YEAR
from qtoggleserver.core.main import (
    _eval_changed_expressions,
    add_dep_change,
    force_eval_expressions,
    pause,
    read_ports,
    resume,
)
from qtoggleserver.slaves import events as slaves_events
from tests.unit.qtoggleserver.mock.ports import MockNumberPort


def _make_mock_slave(name: str) -> MagicMock:
    slave = MagicMock()
    slave.get_name.return_value = name
    return slave


def _pop_pending_dep_changes() -> set[str]:
    changes = set(core_main._pending_dep_changes)
    core_main._pending_dep_changes.clear()
    return changes


def _ts(dt: datetime) -> int:
    return int(dt.timestamp())


class TestGetChangedTimeDeps:
    @pytest.fixture(autouse=True)
    def reset_time_globals(self):
        """Reset all _last_* module globals to 0 before and after each test."""
        for attr in (
            "_last_time",
            "_last_minute",
            "_last_hour",
            "_last_day",
            "_last_week",
            "_last_month",
            "_last_year",
        ):
            setattr(core_main, attr, 0)
        yield
        for attr in (
            "_last_time",
            "_last_minute",
            "_last_hour",
            "_last_day",
            "_last_week",
            "_last_month",
            "_last_year",
        ):
            setattr(core_main, attr, 0)

    def test_same_second_returns_asap_only(self):
        """Calling with the same now_int twice should return second_changed=False and only DEP_ASAP."""
        t = _ts(datetime(2024, 3, 15, 10, 30, 30))
        core_main._get_changed_time_deps(t)  # prime
        second_changed, changed = core_main._get_changed_time_deps(t)
        assert second_changed is False
        assert changed == {DEP_ASAP}

    def test_second_changes(self):
        """A new second within the same minute should add DEP_SECOND."""
        t0 = _ts(datetime(2024, 3, 15, 10, 30, 30))
        t1 = _ts(datetime(2024, 3, 15, 10, 30, 31))
        core_main._get_changed_time_deps(t0)
        second_changed, changed = core_main._get_changed_time_deps(t1)
        assert second_changed is True
        assert changed == {DEP_ASAP, DEP_SECOND}

    def test_minute_changes(self):
        """A new minute within the same hour should add DEP_SECOND and DEP_MINUTE."""
        t0 = _ts(datetime(2024, 3, 15, 10, 30, 30))
        t1 = _ts(datetime(2024, 3, 15, 10, 31, 0))
        core_main._get_changed_time_deps(t0)
        second_changed, changed = core_main._get_changed_time_deps(t1)
        assert second_changed is True
        assert changed == {DEP_ASAP, DEP_SECOND, DEP_MINUTE}

    def test_hour_changes(self):
        """A new hour within the same day should add DEP_SECOND, DEP_MINUTE and DEP_HOUR."""
        t0 = _ts(datetime(2024, 3, 15, 10, 30, 30))
        t1 = _ts(datetime(2024, 3, 15, 11, 0, 0))
        core_main._get_changed_time_deps(t0)
        second_changed, changed = core_main._get_changed_time_deps(t1)
        assert second_changed is True
        assert changed == {DEP_ASAP, DEP_SECOND, DEP_MINUTE, DEP_HOUR}

    def test_day_changes(self):
        """A new day within the same month should add DEP_SECOND through DEP_DAY."""
        t0 = _ts(datetime(2024, 3, 15, 10, 30, 30))
        t1 = _ts(datetime(2024, 3, 16, 10, 30, 0))
        core_main._get_changed_time_deps(t0)
        second_changed, changed = core_main._get_changed_time_deps(t1)
        assert second_changed is True
        assert changed == {DEP_ASAP, DEP_SECOND, DEP_MINUTE, DEP_HOUR, DEP_DAY}

    def test_month_changes(self):
        """A new month within the same year should add DEP_SECOND through DEP_MONTH."""
        t0 = _ts(datetime(2024, 1, 31, 10, 30, 30))
        t1 = _ts(datetime(2024, 2, 1, 10, 30, 0))
        core_main._get_changed_time_deps(t0)
        second_changed, changed = core_main._get_changed_time_deps(t1)
        assert second_changed is True
        assert changed == {DEP_ASAP, DEP_SECOND, DEP_MINUTE, DEP_HOUR, DEP_DAY, DEP_MONTH}

    def test_year_changes(self):
        """A new year should add all time deps including DEP_YEAR."""
        t0 = _ts(datetime(2023, 12, 31, 10, 30, 30))
        t1 = _ts(datetime(2024, 1, 1, 10, 30, 0))
        core_main._get_changed_time_deps(t0)
        second_changed, changed = core_main._get_changed_time_deps(t1)
        assert second_changed is True
        assert changed == {DEP_ASAP, DEP_SECOND, DEP_MINUTE, DEP_HOUR, DEP_DAY, DEP_MONTH, DEP_YEAR}

    def test_globals_updated(self):
        """After a call, all relevant _last_* globals should reflect the new time."""
        t = _ts(datetime(2024, 3, 15, 10, 30, 30))
        dt = datetime.fromtimestamp(t)
        core_main._get_changed_time_deps(t)
        assert core_main._last_time == t
        assert core_main._last_minute == t // 60
        assert core_main._last_hour == t // 3600
        assert core_main._last_day == dt.day
        assert core_main._last_month == dt.month
        assert core_main._last_year == dt.year


class TestReadPorts:
    async def test_change_time_asap(self, freezer, mocker, mock_num_port1, dummy_utc_datetime):
        """Should call `_eval_changed_expressions` with {DEP_ASAP}, regardless of time changes."""

        freezer.move_to(dummy_utc_datetime)
        await read_ports()
        spy_handle_value_changes = mocker.patch("qtoggleserver.core.main._eval_changed_expressions")
        await read_ports()
        spy_handle_value_changes.assert_called_once_with({DEP_ASAP}, int(time.time() * 1000))

    async def test_change_time_second(self, freezer, mocker, mock_num_port1, dummy_utc_datetime):
        """Should call `_eval_changed_expressions` with {DEP_ASAP, DEP_SECOND} when second changes."""

        freezer.move_to(dummy_utc_datetime)
        await read_ports()

        freezer.move_to(dummy_utc_datetime + timedelta(seconds=1))
        spy_handle_value_changes = mocker.patch("qtoggleserver.core.main._eval_changed_expressions")
        await read_ports()
        spy_handle_value_changes.assert_called_once_with({DEP_ASAP, DEP_SECOND}, int(time.time() * 1000))

    async def test_change_time_minute(self, freezer, mocker, mock_num_port1, dummy_utc_datetime):
        """Should call `_eval_changed_expressions` with {DEP_ASAP, DEP_SECOND, DEP_MINUTE} when minute changes."""

        freezer.move_to(dummy_utc_datetime)
        await read_ports()

        freezer.move_to(dummy_utc_datetime + timedelta(minutes=1))
        spy_handle_value_changes = mocker.patch("qtoggleserver.core.main._eval_changed_expressions")
        await read_ports()
        spy_handle_value_changes.assert_called_once_with({DEP_ASAP, DEP_SECOND, DEP_MINUTE}, int(time.time() * 1000))

    async def test_change_time_hour(self, freezer, mocker, mock_num_port1, dummy_utc_datetime):
        """Should call `_eval_changed_expressions` with {DEP_ASAP, DEP_SECOND, DEP_MINUTE, DEP_HOUR} whenever hour
        changes."""

        freezer.move_to(dummy_utc_datetime)
        await read_ports()

        freezer.move_to(dummy_utc_datetime + timedelta(hours=1))
        spy_handle_value_changes = mocker.patch("qtoggleserver.core.main._eval_changed_expressions")
        await read_ports()
        spy_handle_value_changes.assert_called_once_with(
            {DEP_ASAP, DEP_SECOND, DEP_MINUTE, DEP_HOUR}, int(time.time() * 1000)
        )

    async def test_change_time_day(self, freezer, mocker, mock_num_port1, dummy_utc_datetime):
        """Should call `_eval_changed_expressions` with {DEP_ASAP, DEP_SECOND, DEP_MINUTE, DEP_HOUR, DEP_DAY} when day
        changes."""

        freezer.move_to(datetime(2019, 1, 30, 23, 30, 30))
        await read_ports()

        freezer.move_to(datetime(2019, 1, 31, 0, 0, 0))
        spy_handle_value_changes = mocker.patch("qtoggleserver.core.main._eval_changed_expressions")
        await read_ports()
        spy_handle_value_changes.assert_called_once_with(
            {DEP_ASAP, DEP_SECOND, DEP_MINUTE, DEP_HOUR, DEP_DAY}, int(time.time() * 1000)
        )

    async def test_change_time_month(self, freezer, mocker, mock_num_port1, dummy_utc_datetime):
        """Should call `_eval_changed_expressions` with {DEP_ASAP, DEP_SECOND, DEP_MINUTE, DEP_HOUR, DEP_DAY, DEP_MONTH}
        when month changes."""

        freezer.move_to(datetime(2019, 1, 31, 23, 30, 30))
        await read_ports()

        freezer.move_to(datetime(2019, 2, 1, 0, 0, 0))
        spy_handle_value_changes = mocker.patch("qtoggleserver.core.main._eval_changed_expressions")
        await read_ports()
        spy_handle_value_changes.assert_called_once_with(
            {DEP_ASAP, DEP_SECOND, DEP_MINUTE, DEP_HOUR, DEP_DAY, DEP_MONTH},
            int(time.time() * 1000),
        )

    async def test_change_time_year(self, freezer, mocker, mock_num_port1, dummy_utc_datetime):
        """Should call `_eval_changed_expressions` with {DEP_ASAP, DEP_SECOND, DEP_MINUTE, DEP_HOUR, DEP_DAY, DEP_MONTH,
        DEP_YEAR} when year changes."""

        freezer.move_to(datetime(2019, 12, 31, 23, 30, 30))
        await read_ports()

        freezer.move_to(datetime(2020, 1, 1, 0, 0, 0))
        spy_handle_value_changes = mocker.patch("qtoggleserver.core.main._eval_changed_expressions")
        await read_ports()
        spy_handle_value_changes.assert_called_once_with(
            {DEP_ASAP, DEP_SECOND, DEP_MINUTE, DEP_HOUR, DEP_DAY, DEP_MONTH, DEP_YEAR},
            int(time.time() * 1000),
        )

    async def test_ports_to_read_specific_ports(
        self, freezer, mocker, mock_num_port1, mock_num_port2, dummy_utc_datetime
    ):
        """Should only read specified ports when `ports_to_read` is provided."""

        freezer.move_to(dummy_utc_datetime)
        await read_ports()
        spy_handle_value_changes = mocker.patch("qtoggleserver.core.main._eval_changed_expressions")

        await read_ports(ports_to_read=[mock_num_port2])
        spy_handle_value_changes.assert_called_once_with({DEP_ASAP}, int(time.time() * 1000))

    async def test_ports_to_read_skip_time_changes(self, freezer, mocker, mock_num_port1, dummy_utc_datetime):
        """Should not add time dependencies when `ports_to_read` is provided, even if time changes."""

        freezer.move_to(dummy_utc_datetime)
        await read_ports()

        freezer.move_to(dummy_utc_datetime + timedelta(seconds=1))
        spy_handle_value_changes = mocker.patch("qtoggleserver.core.main._eval_changed_expressions")

        await read_ports(ports_to_read=[mock_num_port1])
        spy_handle_value_changes.assert_called_once_with({DEP_ASAP}, int(time.time() * 1000))

    async def test_ports_to_read_empty_list(self, freezer, mocker, mock_num_port1, dummy_utc_datetime):
        """Should handle empty ports list gracefully when `ports_to_read` is an empty list."""

        freezer.move_to(dummy_utc_datetime)
        await read_ports()
        spy_handle_value_changes = mocker.patch("qtoggleserver.core.main._eval_changed_expressions")

        await read_ports(ports_to_read=[])
        spy_handle_value_changes.assert_called_once_with({DEP_ASAP}, int(time.time() * 1000))


class TestReadPortsLastRead:
    async def test_unchanged_value_updates_timestamp(self, freezer, mocker, mock_num_port1, dummy_utc_datetime):
        """Should record the time of a successful read even if the value hasn't changed, without saving the port or
        triggering a value change."""

        freezer.move_to(dummy_utc_datetime)
        mock_num_port1.set_read_value(10)

        freezer.move_to(dummy_utc_datetime + timedelta(seconds=5))
        mock_num_port1.set_next_value(10)
        mocker.patch.object(mock_num_port1, "save_asap")
        mocker.patch.object(mock_num_port1, "trigger_value_change")

        await read_ports(ports_to_read=[mock_num_port1])

        assert mock_num_port1._last_read_value == (10, int(time.time() * 1000))
        mock_num_port1.save_asap.assert_not_called()
        mock_num_port1.trigger_value_change.assert_not_called()

    async def test_changed_value_saves_port(self, freezer, mocker, mock_num_port1, dummy_utc_datetime):
        """Should record the read, save the port and trigger a value change when the value has changed."""

        freezer.move_to(dummy_utc_datetime)
        mock_num_port1.set_read_value(10)
        mock_num_port1.set_next_value(20)
        mocker.patch.object(mock_num_port1, "save_asap")
        mocker.patch.object(mock_num_port1, "trigger_value_change")

        await read_ports(ports_to_read=[mock_num_port1])

        assert mock_num_port1._last_read_value == (20, int(time.time() * 1000))
        mock_num_port1.save_asap.assert_called_once()
        mock_num_port1.trigger_value_change.assert_called_once_with(10, 20)

    async def test_skipped_read_keeps_timestamp(self, freezer, mock_num_port1, dummy_utc_datetime):
        """Should not record a skipped read."""

        freezer.move_to(dummy_utc_datetime)
        mock_num_port1.set_read_value(10)
        last_read_value = mock_num_port1._last_read_value

        freezer.move_to(dummy_utc_datetime + timedelta(seconds=5))
        await read_ports(ports_to_read=[mock_num_port1])

        assert mock_num_port1._last_read_value == last_read_value

    async def test_read_error_keeps_timestamp(self, freezer, mocker, mock_num_port1, dummy_utc_datetime):
        """Should not record a failed read."""

        freezer.move_to(dummy_utc_datetime)
        mock_num_port1.set_read_value(10)
        last_read_value = mock_num_port1._last_read_value

        freezer.move_to(dummy_utc_datetime + timedelta(seconds=5))
        mocker.patch.object(mock_num_port1, "read_value", side_effect=Exception("read failed"))
        mocker.patch.object(core_main, "_ports_with_read_error", set())
        await read_ports(ports_to_read=[mock_num_port1])

        assert mock_num_port1._last_read_value == last_read_value


class TestReadPortsLastValue:
    async def test_stale_read_after_write_wins(self, freezer, mocker, mock_num_port1, dummy_utc_datetime):
        """Should make the last read value the last value after a later read, even if it still shows the value from
        before the write."""

        freezer.move_to(dummy_utc_datetime)
        mock_num_port1.set_writable(True)
        mock_num_port1.set_read_value(3)
        await mock_num_port1.transform_and_write_value(5)
        assert mock_num_port1.get_last_value() == 5

        freezer.move_to(dummy_utc_datetime + timedelta(seconds=1))
        mock_num_port1.set_next_value(3)
        await read_ports(ports_to_read=[mock_num_port1])

        assert mock_num_port1.get_last_value() == 3

    async def test_read_started_before_write_ended_loses(self, freezer, mocker, mock_num_port1, dummy_utc_datetime):
        """Should keep the written value as last value when a read that started before the write ended returns the
        old value."""

        freezer.move_to(dummy_utc_datetime)
        mock_num_port1.set_writable(True)
        mock_num_port1.set_read_value(3)

        async def slow_read() -> int:
            freezer.move_to(dummy_utc_datetime + timedelta(seconds=1))
            await mock_num_port1.transform_and_write_value(5)
            freezer.move_to(dummy_utc_datetime + timedelta(seconds=2))
            return 3

        mocker.patch.object(mock_num_port1, "read_value", side_effect=slow_read)
        await read_ports(ports_to_read=[mock_num_port1])

        assert mock_num_port1.get_last_value() == 5

    async def test_value_taken_before_write_loses(self, freezer, mocker, mock_num_port1, dummy_utc_datetime):
        """Should keep the written value as last value when a read, done after the write, returns a value the port took
        before the write (e.g. a polled value)."""

        freezer.move_to(dummy_utc_datetime)
        taken_ms = int(time.time() * 1000)
        mock_num_port1.set_writable(True)
        mock_num_port1.set_read_value(3)

        freezer.move_to(dummy_utc_datetime + timedelta(seconds=1))
        await mock_num_port1.transform_and_write_value(5)

        freezer.move_to(dummy_utc_datetime + timedelta(seconds=2))
        mock_num_port1.set_next_value(3)
        mocker.patch.object(mock_num_port1, "get_read_value_time", return_value=taken_ms)
        await read_ports(ports_to_read=[mock_num_port1])

        assert mock_num_port1.get_last_value() == 5
        assert mock_num_port1._last_read_value == (3, taken_ms)

    async def test_value_time_after_read_start_ignored(self, freezer, mocker, mock_num_port1, dummy_utc_datetime):
        """Should never stamp a read later than when it started, whatever time the port reports."""

        freezer.move_to(dummy_utc_datetime)
        started_ms = int(time.time() * 1000)
        mock_num_port1.set_next_value(3)
        mocker.patch.object(mock_num_port1, "get_read_value_time", return_value=started_ms + 5000)
        await read_ports(ports_to_read=[mock_num_port1])

        assert mock_num_port1._last_read_value == (3, started_ms)

    async def test_unavailable_read_after_write_keeps_written(
        self, freezer, mocker, mock_num_port1, dummy_utc_datetime
    ):
        """Should keep the last written value as last value when reads keep returning an unavailable value."""

        freezer.move_to(dummy_utc_datetime)
        mock_num_port1.set_writable(True)
        mock_num_port1.set_read_value(None)
        await mock_num_port1.transform_and_write_value(5)

        freezer.move_to(dummy_utc_datetime + timedelta(seconds=1))
        mocker.patch.object(mock_num_port1, "read_value", return_value=None)
        await read_ports(ports_to_read=[mock_num_port1])

        assert mock_num_port1.get_last_value() == 5

    async def test_unavailable_read_ignored(self, freezer, mocker, mock_num_port1, dummy_utc_datetime):
        """Should keep the last read value and its time, and trigger no value change, when a read is unavailable."""

        freezer.move_to(dummy_utc_datetime)
        mock_num_port1.set_read_value(10)
        read_time_ms = int(time.time() * 1000)

        freezer.move_to(dummy_utc_datetime + timedelta(seconds=1))
        mocker.patch.object(mock_num_port1, "read_value", return_value=None)
        mocker.patch.object(mock_num_port1, "trigger_value_change")
        await read_ports(ports_to_read=[mock_num_port1])

        assert mock_num_port1._last_read_value == (10, read_time_ms)
        mock_num_port1.trigger_value_change.assert_not_called()


class TestReadPortsEnforceValue:
    """Test that a read change away from the last written value writes it again, when `enforce_value` is on."""

    @pytest.fixture
    async def port(self, mock_num_port1, mocker):
        mock_num_port1.set_writable(True)
        await mock_num_port1.set_attr("enforce_value", True)
        mock_num_port1.set_read_value(5)
        await mock_num_port1.transform_and_write_value(5)
        mocker.spy(mock_num_port1, "push_write")

        return mock_num_port1

    async def test_enforces_after_change(self, port):
        port.set_next_value(3)
        await read_ports(ports_to_read=[port])

        port.push_write.assert_called_once_with(5)

    async def test_off_by_default(self, port):
        await port.set_attr("enforce_value", False)

        port.set_next_value(3)
        await read_ports(ports_to_read=[port])

        port.push_write.assert_not_called()

    async def test_same_read_ignored(self, port):
        """A read that repeats the previous one, such as a stale read right after a write, must not enforce."""

        port.set_read_value(3)
        await port.transform_and_write_value(5)

        port.set_next_value(3)
        await read_ports(ports_to_read=[port])

        port.push_write.assert_not_called()

    async def test_change_to_written_value_ignored(self, port):
        port.set_read_value(3)

        port.set_next_value(5)
        await read_ports(ports_to_read=[port])

        port.push_write.assert_not_called()

    async def test_unavailable_read_ignored(self, port, mocker):
        mocker.patch.object(port, "read_value", return_value=None)

        await read_ports(ports_to_read=[port])

        port.push_write.assert_not_called()

    async def test_no_last_written_value(self, port):
        port._last_written_value = None

        port.set_next_value(3)
        await read_ports(ports_to_read=[port])

        port.push_write.assert_not_called()

    async def test_pending_write(self, port, mocker):
        mocker.patch.object(port, "get_pending_value", return_value=7)

        port.set_next_value(3)
        await read_ports(ports_to_read=[port])

        port.push_write.assert_not_called()

    async def test_paused_after_failed_write(self, port, mocker):
        """After a write fails for good, the last written value is older than the newest request, so enforcing must
        wait for the next successful write."""

        mocker.patch.object(port, "write_value", side_effect=core_ports.PortWriteError("nope"))
        with pytest.raises(core_ports.PortWriteError):
            await port.transform_and_write_value(7)

        port.set_next_value(3)
        await read_ports(ports_to_read=[port])
        port.push_write.assert_not_called()

        mocker.patch.object(port, "write_value")
        await port.transform_and_write_value(8)

        port.set_next_value(4)
        await read_ports(ports_to_read=[port])
        port.push_write.assert_called_once_with(8)


class TestHandleChanges:
    async def test_self_port_value_no_trigger_eval(self, mocker, mock_num_port1):
        """Should not trigger a port's expression evaluation when its own value changes, if it refers to it via `$`."""

        mock_num_port1.set_writable(True)
        mock_num_port1.set_expression("MUL($, 2)")
        mocker.patch.object(mock_num_port1, "eval_and_push_write")

        await _eval_changed_expressions(
            changes={"$nid1"},
            now_ms=0,
        )
        mock_num_port1.eval_and_push_write.assert_not_called()

    async def test_own_port_value_trigger_eval(self, mocker, mock_num_port1):
        """Should trigger a port's expression evaluation if the expression depends on itself through `$<own_id>`."""

        mock_num_port1.set_writable(True)
        mock_num_port1.set_expression("MUL($nid1, 2)")
        mocker.patch.object(mock_num_port1, "eval_and_push_write")

        await _eval_changed_expressions(
            changes={"$nid1"},
            now_ms=0,
        )
        mock_num_port1.eval_and_push_write.assert_called_once()

    async def test_disabled_port_no_trigger_eval(self, mocker, mock_num_port1):
        """Should not trigger a port's expression evaluation if the port is disabled."""

        mock_num_port1.set_writable(True)
        mock_num_port1.set_expression("TIMEMS()")
        force_eval_expressions(mock_num_port1)

        (mocker.patch.object(mock_num_port1, "eval_and_push_write"),)
        (mocker.patch.object(mock_num_port1, "is_enabled", return_value=False),)

        await _eval_changed_expressions(changes=set(), now_ms=0)
        mock_num_port1.eval_and_push_write.assert_not_called()

    async def test_asap_trigger_eval(self, mocker, mock_num_port1):
        """Should trigger a port's expression evaluation if the expression depends on ASAP."""

        mock_num_port1.set_writable(True)
        mock_num_port1.set_expression("TIMEMS()")
        mocker.patch.object(mock_num_port1, "eval_and_push_write")

        await _eval_changed_expressions(changes={DEP_ASAP}, now_ms=0)
        mock_num_port1.eval_and_push_write.assert_called_once()

    async def test_asap_eval_paused_no_trigger_eval(self, mocker, mock_num_port1):
        """Should not trigger a port's expression evaluation if the expression depends on ASAP but is paused."""

        mock_num_port1.set_writable(True)
        mock_num_port1.set_expression("TIMEMS()")
        e = mock_num_port1.get_expression()
        mocker.patch.object(mock_num_port1, "eval_and_push_write")

        e.pause_asap_eval(1000)
        await _eval_changed_expressions(changes={DEP_ASAP}, now_ms=999)
        mock_num_port1.eval_and_push_write.assert_not_called()

    async def test_asap_eval_not_paused_trigger_eval(self, mocker, mock_num_port1):
        """Should trigger a port's expression evaluation if the expression depends on ASAP and pause expired."""

        mock_num_port1.set_writable(True)
        mock_num_port1.set_expression("TIMEMS()")
        e = mock_num_port1.get_expression()
        mocker.patch.object(mock_num_port1, "eval_and_push_write")

        e.pause_asap_eval(1000)
        await _eval_changed_expressions(changes={DEP_ASAP}, now_ms=1000)
        mock_num_port1.eval_and_push_write.assert_called_once()

    async def test_removed_port_not_evaluated(self, mocker, mock_num_port2):
        """Should not evaluate a removed port even when a dep it used to depend on changes."""

        port = await core_ports.load_one(MockNumberPort, {"port_id": "nid_temp", "value": None})
        await port.enable()
        port.set_expression("MUL($nid2, 2)")
        mocker.patch.object(port, "eval_and_push_write")

        await port.remove(persisted_data=False)

        await _eval_changed_expressions(
            changes={"$nid2"},
            now_ms=0,
        )
        port.eval_and_push_write.assert_not_called()

    async def test_expression_set_triggers_eval_via_deps(self, mocker, mock_num_port1, mock_num_port2):
        """Should evaluate a port via the deps map after its expression is set and a dep changes."""

        mock_num_port2.set_expression("MUL($nid1, 2)")
        mocker.patch.object(mock_num_port2, "eval_and_push_write")

        await _eval_changed_expressions(
            changes={"$nid1"},
            now_ms=0,
        )
        mock_num_port2.eval_and_push_write.assert_called_once()

    async def test_expression_cleared_stops_eval(self, mocker, mock_num_port1, mock_num_port2):
        """Should not evaluate a port after its expression is cleared, even when a former dep changes."""

        mock_num_port1.set_expression("MUL($nid2, 2)")
        mock_num_port1.set_writable(True)
        await mock_num_port1.attr_set_expression("")
        mocker.patch.object(mock_num_port1, "eval_and_push_write")

        await _eval_changed_expressions(
            changes={"$nid2"},
            now_ms=0,
        )
        mock_num_port1.eval_and_push_write.assert_not_called()


class TestForceEvalExpressions:
    @pytest.fixture(autouse=True)
    def reset_force_eval(self):
        """Ensure force-eval state is clean before and after each test."""
        core_main._force_eval_all_expressions = False
        core_main._force_eval_expression_ports.clear()
        yield
        core_main._force_eval_all_expressions = False
        core_main._force_eval_expression_ports.clear()

    async def test_forced_port_evaluated_without_matching_dep(self, mocker, mock_num_port1, mock_num_port2):
        """Should evaluate a forced port even when changed_set_str contains no dep that port's expression uses."""

        mock_num_port1.set_expression("MUL($nid2, 2)")
        mocker.patch.object(mock_num_port1, "eval_and_push_write")

        force_eval_expressions(mock_num_port1)

        await _eval_changed_expressions(changes={DEP_ASAP}, now_ms=0)
        mock_num_port1.eval_and_push_write.assert_called_once()

    async def test_force_all_evaluates_all_expression_ports(self, mocker, mock_num_port1, mock_num_port2):
        """Should evaluate all expression ports when force_eval_expressions() is called with no argument."""

        mock_num_port1.set_expression("MUL($nid2, 2)")
        mock_num_port2.set_expression("ADD($nid1, 1)")
        mocker.patch.object(mock_num_port1, "eval_and_push_write")
        mocker.patch.object(mock_num_port2, "eval_and_push_write")

        force_eval_expressions()

        await _eval_changed_expressions(changes=set(), now_ms=0)
        mock_num_port1.eval_and_push_write.assert_called_once()
        mock_num_port2.eval_and_push_write.assert_called_once()

    async def test_force_state_consumed_after_eval_changed_expressions(self, mocker, mock_num_port1, mock_num_port2):
        """Should not re-evaluate a forced port on a subsequent _eval_changed_expressions call without re-forcing."""

        mock_num_port1.set_expression("MUL($nid2, 2)")
        mocker.patch.object(mock_num_port1, "eval_and_push_write")

        force_eval_expressions(mock_num_port1)

        await _eval_changed_expressions(changes={DEP_ASAP}, now_ms=0)
        await _eval_changed_expressions(changes={DEP_ASAP}, now_ms=0)
        mock_num_port1.eval_and_push_write.assert_called_once()

    async def test_forced_port_bypasses_asap_pause(self, mocker, mock_num_port1):
        """Should evaluate a forced port even when its only dep is ASAP but ASAP eval is paused."""

        mock_num_port1.set_expression("TIMEMS()")
        e = mock_num_port1.get_expression()
        mocker.patch.object(mock_num_port1, "eval_and_push_write")

        e.pause_asap_eval(1000)
        force_eval_expressions(mock_num_port1)

        await _eval_changed_expressions(changes={DEP_ASAP}, now_ms=999)
        mock_num_port1.eval_and_push_write.assert_called_once()

    async def test_forced_port_without_expression_not_evaluated(self, mocker, mock_num_port1):
        """Should not evaluate a forced port that has no expression set."""

        mocker.patch.object(mock_num_port1, "eval_and_push_write")

        force_eval_expressions(mock_num_port1)

        await _eval_changed_expressions(changes={DEP_ASAP}, now_ms=0)
        mock_num_port1.eval_and_push_write.assert_not_called()


class TestValueDepChanges:
    async def test_flagged_change_triggers_eval(self, mocker, mock_num_port1, mock_num_port2):
        """Should evaluate expressions depending on a value dep flagged from outside the read loop, once."""

        mock_num_port1.set_expression("MUL($nid2, 2)")
        mocker.patch.object(mock_num_port1, "eval_and_push_write")

        add_dep_change("$nid2")
        await _eval_changed_expressions(changes={DEP_ASAP}, now_ms=0)
        await _eval_changed_expressions(changes={DEP_ASAP}, now_ms=0)

        mock_num_port1.eval_and_push_write.assert_called_once()

    async def test_given_changes_not_modified(self):
        """Should not add flagged value dep changes to the set it's given."""

        changes = {DEP_ASAP}
        add_dep_change("$nid2")
        await _eval_changed_expressions(changes=changes, now_ms=0)

        assert changes == {DEP_ASAP}

    async def test_read_change_triggers_eval(self, freezer, mocker, mock_num_port1, mock_num_port2, dummy_utc_datetime):
        """Should evaluate expressions depending on a port whose read value has changed."""

        freezer.move_to(dummy_utc_datetime)
        mock_num_port1.set_expression("MUL($nid2, 2)")
        mocker.patch.object(mock_num_port1, "eval_and_push_write")
        mock_num_port2.set_read_value(10)
        mock_num_port2.set_next_value(20)

        await read_ports(ports_to_read=[mock_num_port2])

        mock_num_port1.eval_and_push_write.assert_called_once()
        assert core_main._pending_dep_changes == set()

    async def test_read_change_flags_read_value_deps(
        self, freezer, mocker, mock_num_port1, mock_num_port2, mock_bool_port1, dummy_utc_datetime
    ):
        """Should evaluate expressions depending on a changed port's read value, but not on its written value."""

        freezer.move_to(dummy_utc_datetime)
        mock_num_port1.set_expression("MUL($nid2?, 2)")
        mock_bool_port1.set_expression("$nid2!")
        mocker.patch.object(mock_num_port1, "eval_and_push_write")
        mocker.patch.object(mock_bool_port1, "eval_and_push_write")
        mock_num_port2.set_read_value(10)
        mock_num_port2.set_next_value(20)

        await read_ports(ports_to_read=[mock_num_port2])

        mock_num_port1.eval_and_push_write.assert_called_once()
        mock_bool_port1.eval_and_push_write.assert_not_called()

    def test_add_value_dep_changes(self):
        """Should flag all forms of a port's value as changed."""

        core_main.add_value_dep_changes("nid1")

        assert core_main._pending_dep_changes == {"$nid1", "$nid1?", "$nid1!"}

    async def test_write_triggers_last_value_deps(self, mocker, mock_num_port1, mock_num_port2, mock_bool_port1):
        """Should evaluate expressions depending on a port's last value when a value becomes pending, but not those
        depending on its read value."""

        mock_num_port1.set_expression("MUL($nid2, 2)")
        mock_bool_port1.set_expression("$nid2?")
        mocker.patch.object(mock_num_port1, "eval_and_push_write")
        mocker.patch.object(mock_bool_port1, "eval_and_push_write")
        mock_num_port2.set_writable(True)
        mock_num_port2._write_queue.clear()
        core_main._pending_dep_changes.clear()

        mock_num_port2.push_write(42)
        await _eval_changed_expressions(changes={DEP_ASAP}, now_ms=0)

        mock_num_port1.eval_and_push_write.assert_called_once()
        mock_bool_port1.eval_and_push_write.assert_not_called()


class TestPauseResume:
    @pytest.fixture(autouse=True)
    def reset_paused(self):
        """Ensure _paused is False before each test and restored after."""
        core_main._paused = False
        yield
        core_main._paused = False

    async def test_resume_allows_read_ports(self, freezer, mocker, mock_num_port1, dummy_utc_datetime):
        """Should allow read_ports() to call _eval_changed_expressions after resume()."""

        freezer.move_to(dummy_utc_datetime)
        await read_ports()  # prime last-time state
        spy = mocker.patch("qtoggleserver.core.main._eval_changed_expressions")
        resume()
        await read_ports()
        spy.assert_called_once()

    async def test_pause_skips_read_ports(self, mocker, mock_num_port1):
        """Should skip _eval_changed_expressions call in read_ports() after pause()."""

        spy = mocker.patch("qtoggleserver.core.main._eval_changed_expressions")
        pause()
        await read_ports()
        spy.assert_not_called()

    async def test_resume_from_paused_state(self, freezer, mocker, mock_num_port1, dummy_utc_datetime):
        """Should resume after an explicit pause, allowing read_ports() to proceed."""

        freezer.move_to(dummy_utc_datetime)
        await read_ports()  # prime last-time state
        pause()
        resume()
        spy = mocker.patch("qtoggleserver.core.main._eval_changed_expressions")
        await read_ports()
        spy.assert_called_once()

    async def test_resume_idempotent(self, freezer, mocker, mock_num_port1, dummy_utc_datetime):
        """Calling resume() multiple times should keep read_ports() running normally."""

        freezer.move_to(dummy_utc_datetime)
        await read_ports()  # prime last-time state
        resume()
        resume()
        spy = mocker.patch("qtoggleserver.core.main._eval_changed_expressions")
        await read_ports()
        spy.assert_called_once()

    async def test_pause_idempotent(self, mocker, mock_num_port1):
        """Calling pause() multiple times should keep read_ports() skipped."""

        spy = mocker.patch("qtoggleserver.core.main._eval_changed_expressions")
        pause()
        pause()
        await read_ports()
        spy.assert_not_called()

    async def test_pause_resume_cycle(self, freezer, mocker, mock_num_port1, dummy_utc_datetime):
        """A full pause -> resume cycle should end with read_ports() executing normally."""

        freezer.move_to(dummy_utc_datetime)
        await read_ports()  # prime last-time state
        pause()
        resume()
        pause()
        resume()
        spy = mocker.patch("qtoggleserver.core.main._eval_changed_expressions")
        await read_ports()
        spy.assert_called_once()


class TestAttrChangeHandler:
    @pytest.fixture(autouse=True)
    def reset_availability(self):
        """Clear availability-tracking state before and after each test."""
        core_main._attr_change_handler._last_availability.clear()
        yield
        core_main._attr_change_handler._last_availability.clear()

    async def test_port_update_adds_attr_dep(self, mock_num_port1):
        """PortUpdate event should add `$port_id:` (and `$port_id`, since the mock port is already enabled) to
        the pending dep changes."""

        event = core_events.PortUpdate(mock_num_port1)
        await event.init_params()
        await core_main._attr_change_handler.process_event(event)
        assert core_main._pending_dep_changes == {"$nid1:", "$nid1", "$nid1?", "$nid1!"}

    async def test_port_add_adds_attr_dep(self, mock_num_port1):
        """PortAdd event should add `$port_id:` (and `$port_id`, since the mock port is already enabled) to
        the pending dep changes."""

        event = core_events.PortAdd(mock_num_port1)
        await event.init_params()
        await core_main._attr_change_handler.process_event(event)
        assert core_main._pending_dep_changes == {"$nid1:", "$nid1", "$nid1?", "$nid1!"}

    async def test_port_rename(self, mock_num_port1):
        """PortRename should add the deps of the new id, and the next update should only add its availability if it has
        changed since before the rename."""

        handler = core_main._attr_change_handler
        handler._last_availability.update({("old", "enabled"): True, ("old", "online"): True})
        event = core_events.PortRename("old", "nid1")
        await event.init_params()
        await handler.process_event(event)
        assert core_main._pending_dep_changes == {"$nid1:", "$nid1", "$nid1?", "$nid1!"}
        assert handler._last_availability == {("nid1", "enabled"): True, ("nid1", "online"): True}

    async def test_port_add_while_disabled_does_not_add_value_dep(self, mocker, mock_num_port1):
        """PortAdd should not add `$port_id` when the port is added while already disabled — a newly added disabled
        port is not a real availability transition, since a nonexistent port was already unavailable."""

        mocker.patch.object(mock_num_port1, "to_json", new_callable=mocker.AsyncMock, return_value={"enabled": False})
        event = core_events.PortAdd(mock_num_port1)
        await event.init_params()
        await core_main._attr_change_handler.process_event(event)
        assert core_main._pending_dep_changes == {"$nid1:"}

    async def test_port_add_seeds_availability_so_later_update_does_not_repeat(self, mock_num_port1):
        """After a PortAdd for an already-enabled port seeds `_last_availability`, a later unrelated PortUpdate (with
        `enabled` still `true`) should not add `$port_id` again — this is what makes registering the handler before
        ports are loaded at startup (see startup.py) actually pay off, instead of every port's first post-startup
        event looking like a spurious availability transition."""

        add_event = core_events.PortAdd(mock_num_port1)
        await add_event.init_params()
        await core_main._attr_change_handler.process_event(add_event)
        assert core_main._pending_dep_changes == {"$nid1:", "$nid1", "$nid1?", "$nid1!"}
        core_main._pending_dep_changes.clear()

        update_event = core_events.PortUpdate(mock_num_port1)
        await update_event.init_params()
        await core_main._attr_change_handler.process_event(update_event)
        assert core_main._pending_dep_changes == {"$nid1:"}

    async def test_port_remove_adds_attr_dep(self, mock_num_port1):
        """PortRemove event should add `$port_id:` to the pending dep changes."""

        event = core_events.PortRemove(mock_num_port1)
        await event.init_params()
        await core_main._attr_change_handler.process_event(event)
        assert core_main._pending_dep_changes == {"$nid1:"}

    async def test_enabled_transition_adds_value_dep(self, mocker, mock_num_port1):
        """`$port_id` should be added whenever `enabled` is observed transitioning, in either direction."""

        mocker.patch.object(mock_num_port1, "to_json", new_callable=mocker.AsyncMock, return_value={"enabled": False})
        event = core_events.PortUpdate(mock_num_port1)
        await event.init_params()
        await core_main._attr_change_handler.process_event(event)
        assert core_main._pending_dep_changes == {"$nid1:"}
        core_main._pending_dep_changes.clear()

        mock_num_port1.to_json.return_value = {"enabled": True}
        event = core_events.PortUpdate(mock_num_port1)
        await event.init_params()
        await core_main._attr_change_handler.process_event(event)
        assert core_main._pending_dep_changes == {"$nid1:", "$nid1", "$nid1?", "$nid1!"}  # rising edge
        core_main._pending_dep_changes.clear()

        mock_num_port1.to_json.return_value = {"enabled": False}
        event = core_events.PortUpdate(mock_num_port1)
        await event.init_params()
        await core_main._attr_change_handler.process_event(event)
        assert core_main._pending_dep_changes == {"$nid1:", "$nid1", "$nid1?", "$nid1!"}  # falling edge

    async def test_enabled_steady_state_does_not_repeat(self, mocker, mock_num_port1):
        """`$port_id` should only be added once while `enabled` stays `true` across events."""

        mocker.patch.object(mock_num_port1, "to_json", new_callable=mocker.AsyncMock, return_value={"enabled": True})
        event = core_events.PortUpdate(mock_num_port1)
        await event.init_params()
        await core_main._attr_change_handler.process_event(event)
        core_main._pending_dep_changes.clear()

        event = core_events.PortUpdate(mock_num_port1)
        await event.init_params()
        await core_main._attr_change_handler.process_event(event)
        assert core_main._pending_dep_changes == {"$nid1:"}

    async def test_disabled_steady_state_does_not_repeat(self, mocker, mock_num_port1):
        """`$port_id` should not be added again while `enabled` stays `false` across events."""

        mocker.patch.object(mock_num_port1, "to_json", new_callable=mocker.AsyncMock, return_value={"enabled": False})
        event = core_events.PortUpdate(mock_num_port1)
        await event.init_params()
        await core_main._attr_change_handler.process_event(event)
        core_main._pending_dep_changes.clear()

        event = core_events.PortUpdate(mock_num_port1)
        await event.init_params()
        await core_main._attr_change_handler.process_event(event)
        assert core_main._pending_dep_changes == {"$nid1:"}

    async def test_online_transition_adds_value_dep(self, mocker, mock_num_port1):
        """`$port_id` should be added when `online` (independently of `enabled`) transitions to `true`."""

        mocker.patch.object(
            mock_num_port1,
            "to_json",
            new_callable=mocker.AsyncMock,
            return_value={"enabled": True, "online": False},
        )
        event = core_events.PortUpdate(mock_num_port1)
        await event.init_params()
        await core_main._attr_change_handler.process_event(event)
        assert core_main._pending_dep_changes == {
            "$nid1:",
            "$nid1",
            "$nid1?",
            "$nid1!",
        }  # from the `enabled` transition
        core_main._pending_dep_changes.clear()

        mock_num_port1.to_json.return_value = {"enabled": True, "online": True}
        event = core_events.PortUpdate(mock_num_port1)
        await event.init_params()
        await core_main._attr_change_handler.process_event(event)
        assert core_main._pending_dep_changes == {"$nid1:", "$nid1", "$nid1?", "$nid1!"}  # from the `online` transition
        core_main._pending_dep_changes.clear()

        mock_num_port1.to_json.return_value = {"enabled": True, "online": False}
        event = core_events.PortUpdate(mock_num_port1)
        await event.init_params()
        await core_main._attr_change_handler.process_event(event)
        assert core_main._pending_dep_changes == {
            "$nid1:",
            "$nid1",
            "$nid1?",
            "$nid1!",
        }  # from the `online` falling edge

    async def test_enabled_and_online_same_event_adds_dep_once(self, mocker, mock_num_port1):
        """`$port_id` should be added only once even if both `enabled` and `online` newly become `true`."""

        mocker.patch.object(
            mock_num_port1,
            "to_json",
            new_callable=mocker.AsyncMock,
            return_value={"enabled": True, "online": True},
        )
        event = core_events.PortUpdate(mock_num_port1)
        await event.init_params()
        await core_main._attr_change_handler.process_event(event)
        assert core_main._pending_dep_changes == {"$nid1:", "$nid1", "$nid1?", "$nid1!"}

    async def test_enabled_and_online_same_event_removes_dep_once(self, mocker, mock_num_port1):
        """`$port_id` should be added only once even if both `enabled` and `online` newly become `false`."""

        mocker.patch.object(
            mock_num_port1,
            "to_json",
            new_callable=mocker.AsyncMock,
            return_value={"enabled": True, "online": True},
        )
        event = core_events.PortUpdate(mock_num_port1)
        await event.init_params()
        await core_main._attr_change_handler.process_event(event)
        core_main._pending_dep_changes.clear()

        mock_num_port1.to_json.return_value = {"enabled": False, "online": False}
        event = core_events.PortUpdate(mock_num_port1)
        await event.init_params()
        await core_main._attr_change_handler.process_event(event)
        assert core_main._pending_dep_changes == {"$nid1:", "$nid1", "$nid1?", "$nid1!"}

    async def test_port_remove_while_available_adds_value_dep(self, mocker, mock_num_port1):
        """PortRemove should add `$port_id` too when the port was available right before being removed, since
        removal makes its value unavailable — this is what makes `AVAILABLE()`/`DEFAULT()` pick up the removal."""

        mocker.patch.object(mock_num_port1, "to_json", new_callable=mocker.AsyncMock, return_value={"enabled": True})
        event = core_events.PortUpdate(mock_num_port1)
        await event.init_params()
        await core_main._attr_change_handler.process_event(event)
        core_main._pending_dep_changes.clear()

        event = core_events.PortRemove(mock_num_port1)
        await event.init_params()
        await core_main._attr_change_handler.process_event(event)
        assert core_main._pending_dep_changes == {"$nid1:", "$nid1", "$nid1?", "$nid1!"}

    async def test_port_remove_while_unavailable_does_not_add_value_dep(self, mocker, mock_num_port1):
        """PortRemove should not add `$port_id` when the port was already unavailable before being removed."""

        mocker.patch.object(mock_num_port1, "to_json", new_callable=mocker.AsyncMock, return_value={"enabled": False})
        event = core_events.PortUpdate(mock_num_port1)
        await event.init_params()
        await core_main._attr_change_handler.process_event(event)
        core_main._pending_dep_changes.clear()

        event = core_events.PortRemove(mock_num_port1)
        await event.init_params()
        await core_main._attr_change_handler.process_event(event)
        assert core_main._pending_dep_changes == {"$nid1:"}

    async def test_port_remove_clears_availability_tracking(self, mocker, mock_num_port1):
        """PortRemove should clear tracked availability so a later re-add is treated as a fresh transition."""

        mocker.patch.object(mock_num_port1, "to_json", new_callable=mocker.AsyncMock, return_value={"enabled": True})
        event = core_events.PortUpdate(mock_num_port1)
        await event.init_params()
        await core_main._attr_change_handler.process_event(event)
        core_main._pending_dep_changes.clear()

        event = core_events.PortRemove(mock_num_port1)
        await event.init_params()
        await core_main._attr_change_handler.process_event(event)
        core_main._pending_dep_changes.clear()

        event = core_events.PortAdd(mock_num_port1)
        await event.init_params()
        await core_main._attr_change_handler.process_event(event)
        assert core_main._pending_dep_changes == {"$nid1:", "$nid1", "$nid1?", "$nid1!"}

    async def test_device_update_adds_device_dep(self):
        """DeviceUpdate event should add `#:` to the pending dep changes."""

        event = core_events.DeviceUpdate()
        await event.init_params()
        await core_main._attr_change_handler.process_event(event)
        assert core_main._pending_dep_changes == {"#:"}

    async def test_value_change_ignored(self, mock_num_port1):
        """ValueChange event should not modify the pending dep changes."""

        event = core_events.ValueChange(None, 42, mock_num_port1)
        await event.init_params()
        await core_main._attr_change_handler.process_event(event)
        assert core_main._pending_dep_changes == set()

    async def test_multiple_events_accumulate(self, mock_num_port1, mock_num_port2):
        """Multiple port events should accumulate their dep strings."""

        event1 = core_events.PortUpdate(mock_num_port1)
        await event1.init_params()
        await core_main._attr_change_handler.process_event(event1)

        event2 = core_events.PortUpdate(mock_num_port2)
        await event2.init_params()
        await core_main._attr_change_handler.process_event(event2)

        assert core_main._pending_dep_changes == {
            "$nid1:",
            "$nid1",
            "$nid1?",
            "$nid1!",
            "$nid2:",
            "$nid2",
            "$nid2?",
            "$nid2!",
        }

    async def test_port_and_device_events_accumulate(self, mock_num_port1):
        """Port and device events should both accumulate into the pending dep changes."""

        port_event = core_events.PortUpdate(mock_num_port1)
        await port_event.init_params()
        await core_main._attr_change_handler.process_event(port_event)

        device_event = core_events.DeviceUpdate()
        await device_event.init_params()
        await core_main._attr_change_handler.process_event(device_event)

        assert core_main._pending_dep_changes == {"$nid1:", "$nid1", "$nid1?", "$nid1!", "#:"}

    async def test_read_ports_evaluates_flagged_attr_dep(
        self, freezer, mocker, mock_num_port1, mock_num_port2, dummy_utc_datetime
    ):
        """read_ports() should evaluate expressions depending on a port attr flagged by an event, and clear it."""

        freezer.move_to(dummy_utc_datetime)
        await read_ports()  # prime time state

        mock_num_port2.set_expression("$nid1:enabled")
        mocker.patch.object(mock_num_port2, "eval_and_push_write")
        core_main.add_dep_change("$nid1:")
        await read_ports()

        mock_num_port2.eval_and_push_write.assert_called_once()
        assert core_main._pending_dep_changes == set()

    async def test_read_ports_evaluates_flagged_device_dep(self, freezer, mocker, mock_num_port1, dummy_utc_datetime):
        """read_ports() should evaluate expressions depending on device attrs when `#:` was flagged by an event."""

        freezer.move_to(dummy_utc_datetime)
        await read_ports()  # prime time state

        mock_num_port1.set_expression("#:uptime")
        mocker.patch.object(mock_num_port1, "eval_and_push_write")
        core_main.add_dep_change("#:")
        await read_ports()

        mock_num_port1.eval_and_push_write.assert_called_once()

    async def test_port_attr_dep_triggers_expression_eval(self, mocker, mock_num_port1, mock_num_port2):
        """A port whose expression references $nid1: should be evaluated when `$nid1:` is in changes."""

        mock_num_port2.set_writable(True)
        mock_num_port2.set_expression("$nid1:enabled")
        mocker.patch.object(mock_num_port2, "eval_and_push_write")

        await _eval_changed_expressions(changes={"$nid1:"}, now_ms=0)

        mock_num_port2.eval_and_push_write.assert_called_once()

    async def test_port_enabled_transition_triggers_dependent_value_eval(self, mocker, mock_num_port1, mock_num_port2):
        """A port whose expression references $nid1 (value dep) should be evaluated once nid1's `enabled` transition
        is observed via a PortUpdate event and drained into the deps map lookup, end to end."""

        mock_num_port2.set_writable(True)
        mock_num_port2.set_expression("$nid1")
        mocker.patch.object(mock_num_port2, "eval_and_push_write")
        mocker.patch.object(mock_num_port1, "to_json", new_callable=mocker.AsyncMock, return_value={"enabled": True})

        event = core_events.PortUpdate(mock_num_port1)
        await event.init_params()
        await core_main._attr_change_handler.process_event(event)
        changes = _pop_pending_dep_changes()
        assert "$nid1" in changes

        await _eval_changed_expressions(changes=changes, now_ms=0)

        mock_num_port2.eval_and_push_write.assert_called_once()

    async def test_port_disabled_transition_triggers_dependent_availability_eval(
        self, mocker, mock_num_port1, mock_num_port2
    ):
        """A port whose expression references AVAILABLE($nid1) should be evaluated once nid1's `enabled` transitions
        to `false`, so that it picks up the port becoming unavailable, end to end."""

        mock_num_port2.set_writable(True)
        mock_num_port2.set_expression("AVAILABLE($nid1)")
        mocker.patch.object(mock_num_port2, "eval_and_push_write")
        mocker.patch.object(mock_num_port1, "to_json", new_callable=mocker.AsyncMock, return_value={"enabled": True})

        event = core_events.PortUpdate(mock_num_port1)
        await event.init_params()
        await core_main._attr_change_handler.process_event(event)
        _pop_pending_dep_changes()  # discard the initial rising-edge dep

        mock_num_port1.to_json.return_value = {"enabled": False}
        event = core_events.PortUpdate(mock_num_port1)
        await event.init_params()
        await core_main._attr_change_handler.process_event(event)
        changes = _pop_pending_dep_changes()
        assert "$nid1" in changes

        await _eval_changed_expressions(changes=changes, now_ms=0)

        mock_num_port2.eval_and_push_write.assert_called_once()

    async def test_port_remove_triggers_dependent_default_eval(self, mocker, mock_num_port1, mock_num_port2):
        """A port whose expression references DEFAULT($nid1, ...) should be evaluated once nid1 is removed while
        available, so that it picks up the port becoming unavailable, end to end."""

        mock_num_port2.set_writable(True)
        mock_num_port2.set_expression("DEFAULT($nid1, 0)")
        mocker.patch.object(mock_num_port2, "eval_and_push_write")
        mocker.patch.object(mock_num_port1, "to_json", new_callable=mocker.AsyncMock, return_value={"enabled": True})

        event = core_events.PortUpdate(mock_num_port1)
        await event.init_params()
        await core_main._attr_change_handler.process_event(event)
        _pop_pending_dep_changes()  # discard the initial rising-edge dep

        event = core_events.PortRemove(mock_num_port1)
        await event.init_params()
        await core_main._attr_change_handler.process_event(event)
        changes = _pop_pending_dep_changes()
        assert "$nid1" in changes

        await _eval_changed_expressions(changes=changes, now_ms=0)

        mock_num_port2.eval_and_push_write.assert_called_once()

    async def test_device_dep_triggers_expression_eval(self, mocker, mock_num_port1):
        """A port whose expression references #:attr should be evaluated when `#:` is in changes."""

        mock_num_port1.set_writable(True)
        mock_num_port1.set_expression("#:name")
        mocker.patch.object(mock_num_port1, "eval_and_push_write")

        await _eval_changed_expressions(changes={"#:"}, now_ms=0)

        mock_num_port1.eval_and_push_write.assert_called_once()

    async def test_slave_device_update_adds_slave_dep(self):
        """SlaveDeviceUpdate event should add `#slave_name:` to the pending dep changes."""

        event = slaves_events.SlaveDeviceUpdate(_make_mock_slave("slave1"))
        await event.init_params()
        await core_main._attr_change_handler.process_event(event)
        assert core_main._pending_dep_changes == {"#slave1:"}

    async def test_slave_device_add_adds_slave_dep(self):
        """SlaveDeviceAdd event should add `#slave_name:` to the pending dep changes."""

        event = slaves_events.SlaveDeviceAdd(_make_mock_slave("slave1"))
        await event.init_params()
        await core_main._attr_change_handler.process_event(event)
        assert core_main._pending_dep_changes == {"#slave1:"}

    async def test_slave_device_remove_adds_slave_dep(self):
        """SlaveDeviceRemove event should add `#slave_name:` to the pending dep changes."""

        event = slaves_events.SlaveDeviceRemove(_make_mock_slave("slave1"))
        await event.init_params()
        await core_main._attr_change_handler.process_event(event)
        assert core_main._pending_dep_changes == {"#slave1:"}

    async def test_multiple_slave_events_accumulate(self):
        """Multiple slave device events should accumulate distinct dep strings."""

        event1 = slaves_events.SlaveDeviceUpdate(_make_mock_slave("slave1"))
        await event1.init_params()
        await core_main._attr_change_handler.process_event(event1)

        event2 = slaves_events.SlaveDeviceUpdate(_make_mock_slave("slave2"))
        await event2.init_params()
        await core_main._attr_change_handler.process_event(event2)

        assert core_main._pending_dep_changes == {"#slave1:", "#slave2:"}

    async def test_slave_dep_triggers_expression_eval(self, mocker, mock_num_port1):
        """A port whose expression references #slave1:attr should be evaluated when `#slave1:` is in changes."""

        mock_num_port1.set_writable(True)
        mock_num_port1.set_expression("#slave1:enabled")
        mocker.patch.object(mock_num_port1, "eval_and_push_write")

        await _eval_changed_expressions(changes={"#slave1:"}, now_ms=0)

        mock_num_port1.eval_and_push_write.assert_called_once()
