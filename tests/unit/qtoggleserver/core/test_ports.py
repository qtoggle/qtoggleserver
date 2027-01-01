import asyncio
import logging
import time

from unittest.mock import call

import pytest

from qtoggleserver import persist
from qtoggleserver.conf import settings
from qtoggleserver.core import api as core_api
from qtoggleserver.core import expressions, main
from qtoggleserver.core import ports as core_ports
from qtoggleserver.core.api.funcs import ports as core_api_ports
from qtoggleserver.core.expressions import EvalContext
from qtoggleserver.core.expressions.exceptions import ValueUnavailable
from qtoggleserver.core.ports import PortDisabled, PortWriteError, WriteRequest
from qtoggleserver.core.vports import VirtualPort
from qtoggleserver.peripherals import PeripheralPort
from tests.unit.qtoggleserver.mock.ports import MockNumberPort


class TestPortGetLastValue:
    def test_pending(self, mock_num_port1, mocker):
        """Should return the pending value, since it's not None."""

        mocker.patch.object(mock_num_port1, "get_pending_value", return_value=100)
        mock_num_port1._last_written_value = None
        mock_num_port1._last_read_value = None
        assert mock_num_port1.get_last_value() == 100

        mock_num_port1._last_written_value = (200, 2000)
        mock_num_port1._last_read_value = (300, 1000)
        assert mock_num_port1.get_last_value() == 100

    def test_last_written(self, mock_num_port1, mocker):
        """Should return the last written value."""

        mocker.patch.object(mock_num_port1, "get_pending_value", return_value=None)
        mock_num_port1._last_written_value = (200, 2000)
        mock_num_port1._last_read_value = None
        assert mock_num_port1.get_last_value() == 200

        mock_num_port1._last_read_value = (300, 1000)  # older timestamp
        assert mock_num_port1.get_last_value() == 200

    def test_last_read(self, mock_num_port1, mocker):
        """Should return the last read value."""

        mocker.patch.object(mock_num_port1, "get_pending_value", return_value=None)
        mock_num_port1._last_written_value = None
        mock_num_port1._last_read_value = (300, 2000)
        assert mock_num_port1.get_last_value() == 300

        mock_num_port1._last_written_value = (200, 1000)  # newer timestamp
        assert mock_num_port1.get_last_value() == 300


class TestPortPushWrite:
    def test(self, mock_num_port1, mocker):
        """Should append the value to the write queue, without saving the port, since the queue isn't persisted."""

        mocker.patch.object(mock_num_port1, "save_asap")
        mock_num_port1._write_queue.clear()

        mock_num_port1.push_write(100)

        assert list(mock_num_port1._write_queue) == [WriteRequest(100)]
        mock_num_port1.save_asap.assert_not_called()

    def test_multiple(self, mock_num_port1, mocker):
        """Should append every pushed value to the write queue, in order."""

        mocker.patch.object(mock_num_port1, "save_asap")
        mock_num_port1._write_queue.clear()

        mock_num_port1.push_write(100)
        mock_num_port1.push_write(200)

        assert list(mock_num_port1._write_queue) == [WriteRequest(100), WriteRequest(200)]

    def test_with_future(self, mock_num_port1, mocker):
        """Should attach the given future to the queued write request."""

        mocker.patch.object(mock_num_port1, "save_asap")
        mock_num_port1._write_queue.clear()
        future = asyncio.get_event_loop().create_future()

        mock_num_port1.push_write(100, future=future)

        assert list(mock_num_port1._write_queue) == [WriteRequest(100, future)]

    def test_evicts_oldest_when_full(self, mock_num_port1, mocker):
        """Should fail the future of the oldest request when it gets evicted because the queue is full."""

        mocker.patch.object(mock_num_port1, "save_asap")
        mock_num_port1._write_queue.clear()
        evicted_future = asyncio.get_event_loop().create_future()
        mock_num_port1.push_write(1, future=evicted_future)
        for value in range(2, mock_num_port1._write_queue.maxlen + 1):
            mock_num_port1.push_write(value)

        mock_num_port1.push_write(999)

        assert isinstance(evicted_future.exception(), PortWriteError)
        assert list(mock_num_port1._write_queue)[0].value == 2  # noqa: RUF015
        assert list(mock_num_port1._write_queue)[-1].value == 999


class TestPortWriteQueueOrder:
    async def test_writes_in_push_order(self, mock_num_port1, mocker):
        """Should write queued values oldest first, and leave the port holding the newest one."""

        written = []

        async def record(value):
            written.append(value)

        mocker.patch.object(mock_num_port1, "write_value", new=record)
        mock_num_port1._write_queue.clear()

        for value in (1, 2, 3):
            mock_num_port1.push_write(value)

        assert mock_num_port1.get_pending_value() == 3

        await asyncio.sleep(5 * settings.core.tick_interval / 1000)

        assert written == [1, 2, 3]
        assert mock_num_port1.get_last_written_value() == 3

    async def test_ignores_persisted_queue(self, mock_num_port1, mocker):
        """Should not restore or write a queue found in older persisted data."""

        mocker.patch.object(mock_num_port1, "write_value", new=mocker.AsyncMock())
        mock_num_port1._write_queue.clear()

        await mock_num_port1.from_persisted({"write_queue": [1, 2, 3]})
        await asyncio.sleep(5 * settings.core.tick_interval / 1000)

        assert mock_num_port1.get_pending_value() is None
        mock_num_port1.write_value.assert_not_called()


class TestPortTransformAndWriteValue:
    async def test_pending_during_write_transform(self, mock_num_port1, mocker):
        """Should keep the value pending while the write transform runs, so that it stays the last value."""

        seen = []

        async def transform(context):
            seen.append(mock_num_port1.get_pending_value())
            return 50

        mock_num_port1._transform_write = mocker.MagicMock()
        mock_num_port1._transform_write.eval = transform
        mocker.patch.object(mock_num_port1, "write_value", new=mocker.AsyncMock())

        await mock_num_port1.transform_and_write_value(5)

        assert seen == [5]
        mock_num_port1.write_value.assert_called_once_with(50)
        assert mock_num_port1.get_pending_value() is None
        assert mock_num_port1.get_last_written_value() == 5

    async def test_not_pending_after_unavailable_write_transform(self, mock_num_port1, mocker):
        """Should stop keeping the value pending when the write transform makes it unavailable."""

        mock_num_port1._transform_write = mocker.MagicMock()
        mock_num_port1._transform_write.eval = mocker.AsyncMock(side_effect=ValueUnavailable())

        await mock_num_port1.transform_and_write_value(5)

        assert mock_num_port1.get_pending_value() is None
        assert mock_num_port1.get_last_written_value() is None

    async def test_not_pending_after_failed_write_transform(self, mock_num_port1, mocker):
        """Should stop keeping the value pending when the write transform fails."""

        mock_num_port1._transform_write = mocker.MagicMock()
        mock_num_port1._transform_write.eval = mocker.AsyncMock(side_effect=ValueError("nope"))

        with pytest.raises(ValueError):
            await mock_num_port1.transform_and_write_value(5)

        assert mock_num_port1.get_pending_value() is None


class TestPortToJson:
    async def test_no_pending_value(self, mock_num_port1, mocker):
        """Should not include the pending value, which is internal to the port."""

        mock_num_port1._write_queue.append(WriteRequest(5))

        assert "pending_value" not in await mock_num_port1.to_json()


class TestPortAdaptValueType:
    @pytest.mark.parametrize(
        "value, expected",
        [
            (21.299999999999997, 21.3),
            (0.30000000000000004, 0.3),
            (21.3, 21.3),
            (1e-20, 1e-20),
            (123456789012.345, 123456789012.345),
            (5, 5.0),
        ],
    )
    def test_float_drops_noise(self, value, expected, mock_num_port1):
        assert mock_num_port1.adapt_value_type(value) == expected

    @pytest.mark.parametrize("value, expected", [(28.999999999999996, 29), (2.9, 2), (-2.9, -2), (7, 7)])
    def test_integer_truncates_without_noise(self, value, expected, mock_num_port1, mocker):
        mocker.patch.object(mock_num_port1, "is_integer", return_value=True)
        assert mock_num_port1.adapt_value_type(value) == expected

    async def test_transform_round_trip(self, mock_num_port1, mocker):
        """A value written with `DIV($, 10)` and read back with `MUL($, 10)` should read as the written value."""

        written = []
        mocker.patch.object(mock_num_port1, "write_value", side_effect=lambda v: written.append(v))
        mock_num_port1._transform_write = expressions.parse("nid1", "DIV($, 10)", role=expressions.Role.TRANSFORM_WRITE)
        mock_num_port1._transform_read = expressions.parse("nid1", "MUL($, 10)", role=expressions.Role.TRANSFORM_READ)

        await mock_num_port1.transform_and_write_value(21.3)
        mock_num_port1.set_next_value(written[0])

        assert await mock_num_port1.read_transformed_value() == 21.3

    def test_integer_keeps_large_int_exact(self, mock_num_port1, mocker):
        mocker.patch.object(mock_num_port1, "is_integer", return_value=True)
        assert mock_num_port1.adapt_value_type(2**60) == 2**60

    def test_boolean(self, mock_bool_port1):
        assert mock_bool_port1.adapt_value_type(1) is True

    def test_none(self, mock_num_port1):
        assert mock_num_port1.adapt_value_type(None) is None


class TestPortPushWriteAndWait:
    async def test_resolves_on_success(self, mock_num_port1, mocker):
        """Should return once the pushed value has actually been written, without raising."""

        mock_num_port1._write_queue.clear()
        mocker.patch.object(mock_num_port1, "transform_and_write_value", new=mocker.AsyncMock())

        await mock_num_port1.push_write_and_wait(100)

        mock_num_port1.transform_and_write_value.assert_called_once_with(100)

    async def test_raises_on_failure(self, mock_num_port1, mocker):
        """Should propagate any exception raised while writing the value."""

        mock_num_port1._write_queue.clear()
        mocker.patch.object(
            mock_num_port1, "transform_and_write_value", new=mocker.AsyncMock(side_effect=ValueError("nope"))
        )

        try:
            await mock_num_port1.push_write_and_wait(100)
            assert False, "expected ValueError to be raised"
        except ValueError as e:
            assert str(e) == "nope"

    async def test_logs_failed_write_once(self, mock_num_port1, mocker, caplog):
        mock_num_port1._write_queue.clear()
        mocker.patch.object(mock_num_port1, "write_value", new=mocker.AsyncMock(side_effect=ValueError("nope")))

        with caplog.at_level(logging.ERROR), pytest.raises(ValueError):
            await mock_num_port1.push_write_and_wait(100)

        assert [r.getMessage() for r in caplog.records] == ["failed to write value 100"]

    async def test_logs_failed_write_transform_once(self, mock_num_port1, mocker, caplog):
        mock_num_port1._write_queue.clear()
        mock_num_port1._transform_write = mocker.MagicMock()
        mock_num_port1._transform_write.eval = mocker.AsyncMock(side_effect=ValueError("nope"))

        with caplog.at_level(logging.ERROR), pytest.raises(ValueError):
            await mock_num_port1.push_write_and_wait(100)

        assert [r.getMessage() for r in caplog.records] == ["failed to apply write transform to value 100"]

    async def test_cleanup_fails_pending_futures(self, mock_num_port1, mocker):
        """Should fail the future of the request currently being written, as well as those of any requests still
        sitting in the queue, when the write loop is cancelled (e.g. on port removal). Failed rather than cancelled,
        so that the awaiting API handler can actually catch it."""

        mock_num_port1._write_queue.clear()
        started = asyncio.Event()
        release = asyncio.Event()

        async def blocking_transform(value):
            started.set()
            await release.wait()

        mocker.patch.object(mock_num_port1, "transform_and_write_value", new=blocking_transform)

        future_a = asyncio.get_event_loop().create_future()
        future_b = asyncio.get_event_loop().create_future()
        mock_num_port1.push_write(1, future=future_a)
        mock_num_port1.push_write(2, future=future_b)

        await started.wait()  # one of the two requests is now being (indefinitely) written
        await mock_num_port1.cleanup()

        assert isinstance(future_a.exception(), PortWriteError)
        assert isinstance(future_b.exception(), PortWriteError)
        assert not future_a.cancelled()
        assert not future_b.cancelled()
        # A shared instance would carry the traceback of whichever awaiter raised it first
        assert future_a.exception() is not future_b.exception()


class TestPortDisabledWrites:
    async def test_disable_drops_queued_writes(self, mock_num_port1, mocker):
        """Should drop any queued write when the port gets disabled, since a disabled port can't be written to."""

        mocker.patch.object(mock_num_port1, "transform_and_write_value", new=mocker.AsyncMock())
        mock_num_port1._write_queue.clear()
        mock_num_port1.push_write(100)

        await mock_num_port1.disable()

        assert len(mock_num_port1._write_queue) == 0
        await asyncio.sleep(settings.core.tick_interval / 1000)
        mock_num_port1.transform_and_write_value.assert_not_called()

    async def test_disable_fails_dropped_futures(self, mock_num_port1, mocker):
        """Should fail the futures of the dropped writes, so that no caller is left hanging."""

        mocker.patch.object(mock_num_port1, "transform_and_write_value", new=mocker.AsyncMock())
        mock_num_port1._write_queue.clear()
        future = asyncio.get_event_loop().create_future()
        mock_num_port1.push_write(100, future=future)

        await mock_num_port1.disable()

        assert isinstance(future.exception(), PortDisabled)

    async def test_disable_raises_catchable_error_for_awaiter(self, mock_num_port1, mocker):
        """Should raise PortDisabled, not CancelledError, in a caller awaiting a dropped write. CancelledError is a
        BaseException and would slip through the `except Exception` handlers on the API path."""

        started = asyncio.Event()
        release = asyncio.Event()

        async def blocking_transform(value):
            started.set()
            await release.wait()

        mocker.patch.object(mock_num_port1, "transform_and_write_value", new=blocking_transform)
        mock_num_port1._write_queue.clear()
        mock_num_port1.push_write(1)  # keeps the write loop busy
        await started.wait()

        async def awaiter():
            try:
                await mock_num_port1.push_write_and_wait(100)
            except Exception as e:
                return e

            return None

        task = asyncio.ensure_future(awaiter())
        await asyncio.sleep(0)
        await mock_num_port1.disable()

        # The timeout keeps a regression here a quick failure rather than a hung test run
        assert isinstance(await asyncio.wait_for(asyncio.shield(task), timeout=1), PortDisabled)
        assert not task.cancelled()

    async def test_failed_disable_keeps_queued_writes(self, mock_num_port1, mocker):
        """Should keep the queued writes when disabling fails, since the port stays enabled."""

        mocker.patch.object(mock_num_port1, "handle_disable", new=mocker.AsyncMock(side_effect=ValueError("nope")))
        mock_num_port1._write_queue.clear()
        mock_num_port1.push_write(100)

        try:
            await mock_num_port1.disable()
            assert False, "expected ValueError to be raised"
        except ValueError:
            pass

        assert mock_num_port1.is_enabled()
        assert len(mock_num_port1._write_queue) == 1

    async def test_push_write_refused_while_disabled(self, mock_num_port1, mocker):
        """Should refuse to queue a value for a disabled port, instead of holding it until the port gets enabled."""

        mocker.patch.object(mock_num_port1, "transform_and_write_value", new=mocker.AsyncMock())
        mock_num_port1._write_queue.clear()
        await mock_num_port1.disable()

        future = asyncio.get_event_loop().create_future()
        mock_num_port1.push_write(100, future=future)

        assert len(mock_num_port1._write_queue) == 0
        assert isinstance(future.exception(), PortDisabled)

        await mock_num_port1.enable()
        await asyncio.sleep(2 * settings.core.tick_interval / 1000)
        mock_num_port1.transform_and_write_value.assert_not_called()

    async def test_nothing_written_while_disabling(self, mock_num_port1, mocker):
        """Should neither write nor drop a queued value while `handle_disable()` is suspended. This is the invariant
        the whole change rests on: the port already reports itself as disabled there, so the write loop must leave
        the queue alone and let `disable()` decide what happens to it."""

        written = []

        async def record(value):
            written.append(value)

        mocker.patch.object(mock_num_port1, "write_value", new=record)
        mock_num_port1._write_queue.clear()

        suspended = asyncio.Event()
        release = asyncio.Event()

        async def slow_handle_disable():
            suspended.set()
            await release.wait()

        mocker.patch.object(mock_num_port1, "handle_disable", new=slow_handle_disable)
        mock_num_port1.push_write(100)

        task = asyncio.ensure_future(mock_num_port1.disable())
        await suspended.wait()
        await asyncio.sleep(4 * settings.core.tick_interval / 1000)  # several turns for the write loop

        assert not mock_num_port1.is_enabled()
        assert written == []  # held, not written
        assert len(mock_num_port1._write_queue) == 1  # and not dropped behind `disable()`'s back

        release.set()
        await task

        assert written == []
        assert len(mock_num_port1._write_queue) == 0  # dropped by `disable()`, now that it is done

    async def test_disable_rollback_keeps_queued_write(self, mock_num_port1, mocker):
        """Should keep the queued writes when a suspending `handle_disable()` then fails. The write loop gets a turn
        while the port already reports itself as disabled, and must not drop the queue in that window."""

        written = []

        async def record(value):
            written.append(value)

        mocker.patch.object(mock_num_port1, "transform_and_write_value", new=record)
        mock_num_port1._write_queue.clear()

        async def slow_failing_handle_disable():
            await asyncio.sleep(4 * settings.core.tick_interval / 1000)  # as for a polled or peripheral port
            raise ValueError("nope")

        mocker.patch.object(mock_num_port1, "handle_disable", new=slow_failing_handle_disable)
        future = asyncio.get_event_loop().create_future()
        mock_num_port1.push_write(100, future=future)

        try:
            await mock_num_port1.disable()
            assert False, "expected ValueError to be raised"
        except ValueError:
            pass

        assert mock_num_port1.is_enabled()
        await asyncio.sleep(2 * settings.core.tick_interval / 1000)
        assert written == [100]
        assert future.done() and future.exception() is None

    async def test_disable_keeps_queue_when_re_enabled_meanwhile(self, mock_num_port1, mocker):
        """Should keep the queued writes when the port gets enabled again while `handle_disable()` is suspended,
        instead of failing a live port's writes with PortDisabled."""

        written = []

        async def record(value):
            written.append(value)

        mocker.patch.object(mock_num_port1, "transform_and_write_value", new=record)
        mock_num_port1._write_queue.clear()

        async def slow_reenabling_handle_disable():
            await asyncio.sleep(4 * settings.core.tick_interval / 1000)
            await mock_num_port1.enable()

        mocker.patch.object(mock_num_port1, "handle_disable", new=slow_reenabling_handle_disable)
        future = asyncio.get_event_loop().create_future()
        mock_num_port1.push_write(100, future=future)

        await mock_num_port1.disable()

        assert mock_num_port1.is_enabled()
        await asyncio.sleep(2 * settings.core.tick_interval / 1000)
        assert written == [100]
        assert future.done() and future.exception() is None

    async def test_cancelled_disable_drops_queued_writes(self, mock_num_port1, mocker):
        """Should drop the queued writes when `disable()` is cancelled while `handle_disable()` is suspended. The
        port stays disabled there, so without this the write loop would hold the queue and the awaiter would wait
        forever."""

        mocker.patch.object(mock_num_port1, "transform_and_write_value", new=mocker.AsyncMock())
        mock_num_port1._write_queue.clear()

        async def slow_handle_disable():
            await asyncio.sleep(10)

        mocker.patch.object(mock_num_port1, "handle_disable", new=slow_handle_disable)
        future = asyncio.get_event_loop().create_future()
        mock_num_port1.push_write(100, future=future)

        task = asyncio.ensure_future(mock_num_port1.disable())
        await asyncio.sleep(2 * settings.core.tick_interval / 1000)
        task.cancel()
        try:
            await task
        except asyncio.CancelledError:
            pass

        assert not mock_num_port1.is_enabled()
        assert len(mock_num_port1._write_queue) == 0
        assert isinstance(future.exception(), PortDisabled)

    async def test_failed_enable_does_not_strand_queued_write(self, mock_num_port1, mocker):
        """Should not strand a write queued while `enable()` was running, when that enable then rolls back. The port
        reports itself as enabled until the rollback, so the core loop can push a value in that window."""

        mocker.patch.object(mock_num_port1, "transform_and_write_value", new=mocker.AsyncMock())
        await mock_num_port1.disable()
        mock_num_port1._write_queue.clear()
        future = asyncio.get_event_loop().create_future()

        async def failing_handle_enable():
            mock_num_port1.push_write(100, future=future)
            raise ValueError("nope")

        mocker.patch.object(mock_num_port1, "handle_enable", new=failing_handle_enable)

        try:
            await mock_num_port1.enable()
            assert False, "expected ValueError to be raised"
        except ValueError:
            pass

        assert not mock_num_port1.is_enabled()
        await asyncio.sleep(2 * settings.core.tick_interval / 1000)
        assert isinstance(future.exception(), PortDisabled)
        mock_num_port1.transform_and_write_value.assert_not_called()


class TestPortWaitForReadValue:
    async def test_returns_true_immediately_if_already_matching(self, mock_num_port1):
        mock_num_port1.set_read_value(100)
        assert await mock_num_port1.wait_for_read_value(100, timeout=1) is True

    async def test_returns_false_immediately_for_nonpositive_timeout_without_match(self, mock_num_port1):
        mock_num_port1.set_read_value(0)
        assert await mock_num_port1.wait_for_read_value(100, timeout=0) is False

    async def test_resolves_when_matching_value_is_later_read(self, mock_num_port1):
        mock_num_port1.set_read_value(0)

        async def delayed_read():
            await asyncio.sleep(0.01)
            mock_num_port1.set_read_value(100)

        task = asyncio.create_task(delayed_read())
        try:
            assert await mock_num_port1.wait_for_read_value(100, timeout=1) is True
        finally:
            await task

    async def test_ignores_non_matching_values(self, mock_num_port1):
        """A read value that doesn't match the target shouldn't resolve the wait."""

        mock_num_port1.set_read_value(0)

        async def delayed_reads():
            await asyncio.sleep(0.01)
            mock_num_port1.set_read_value(50)
            await asyncio.sleep(0.01)
            mock_num_port1.set_read_value(100)

        task = asyncio.create_task(delayed_reads())
        try:
            assert await mock_num_port1.wait_for_read_value(100, timeout=1) is True
        finally:
            await task

    async def test_times_out_without_match(self, mock_num_port1):
        mock_num_port1.set_read_value(0)
        assert await mock_num_port1.wait_for_read_value(100, timeout=0.02) is False

    async def test_cleans_up_waiter_after_resolving(self, mock_num_port1):
        mock_num_port1.set_read_value(0)

        async def delayed_read():
            await asyncio.sleep(0.01)
            mock_num_port1.set_read_value(100)

        task = asyncio.create_task(delayed_read())
        try:
            await mock_num_port1.wait_for_read_value(100, timeout=1)
        finally:
            await task
        assert mock_num_port1._value_match_waiters == []

    async def test_cleans_up_waiter_after_timeout(self, mock_num_port1):
        mock_num_port1.set_read_value(0)
        await mock_num_port1.wait_for_read_value(100, timeout=0.02)
        assert mock_num_port1._value_match_waiters == []


class TestPortSetSequence:
    async def test_pushes_each_value_via_push_write(self, mock_num_port1, mocker):
        """Should install a sequence that pushes each value to the write queue via push_write."""

        spy = mocker.spy(mock_num_port1, "push_write")

        await mock_num_port1.set_sequence([1, 2, 3], [1, 1, 1], 1)
        loop_task = mock_num_port1._sequence._loop_task
        await loop_task

        assert spy.call_args_list == [mocker.call(1), mocker.call(2), mocker.call(3)]

    async def test_clears_sequence_and_saves_when_finished(self, mock_num_port1, mocker):
        """Should clear the sequence and mark the port for saving once the sequence finishes."""

        mocker.patch.object(mock_num_port1, "save_asap")

        await mock_num_port1.set_sequence([1], [1], 1)
        loop_task = mock_num_port1._sequence._loop_task
        await loop_task

        assert mock_num_port1._sequence is None
        mock_num_port1.save_asap.assert_called()

    async def test_cancels_previous_sequence(self, mock_num_port1, mocker):
        """Should cancel any currently running sequence before installing a new one."""

        await mock_num_port1.set_sequence([1, 2], [1000, 1000], 1)
        old_sequence = mock_num_port1._sequence
        spy_cancel = mocker.spy(old_sequence, "cancel")

        await mock_num_port1.set_sequence([3], [1], 1)

        spy_cancel.assert_called_once()
        assert mock_num_port1._sequence is not old_sequence

        await mock_num_port1._sequence.cancel()

    async def test_empty_values_only_cancels(self, mock_num_port1, mocker):
        """Should cancel any existing sequence and not install a new one when values is empty."""

        await mock_num_port1.set_sequence([1, 2], [1000, 1000], 1)
        old_sequence = mock_num_port1._sequence
        spy_cancel = mocker.spy(old_sequence, "cancel")

        await mock_num_port1.set_sequence([], [], 1)

        spy_cancel.assert_called_once()
        assert mock_num_port1._sequence is None


class TestPortEvalAndPushWrite:
    async def test(self, mock_num_port1, mock_num_port2, mocker):
        """Should evaluate the expression with the provided eval context and push the result to the write queue."""

        mock_eval_context = mocker.Mock()
        mock_expression = mocker.Mock()
        mock_expression.eval = mocker.AsyncMock(return_value=99)
        mocker.patch.object(mock_num_port1, "get_expression", return_value=mock_expression)

        mocker.patch.object(mock_num_port1, "adapt_value_type", return_value=100)
        mocker.patch.object(mock_num_port1, "get_last_value", return_value=None)
        mocker.patch.object(mock_num_port1, "push_write")

        await mock_num_port1.eval_and_push_write(mock_eval_context)

        mock_expression.eval.assert_called_once_with(mock_eval_context)
        mock_num_port1.adapt_value_type.assert_called_once_with(mock_expression.eval.return_value)
        mock_num_port1.push_write.assert_called_once_with(100)

    async def test_same_as_last_value_not_written(self, mock_num_port1, mocker):
        """Should not push anything to the write queue if the evaluated value equals the last value."""

        mock_eval_context = mocker.Mock()
        mock_expression = mocker.Mock()
        mock_expression.eval = mocker.AsyncMock(return_value=99)
        mocker.patch.object(mock_num_port1, "get_expression", return_value=mock_expression)

        mocker.patch.object(mock_num_port1, "adapt_value_type", return_value=100)
        mocker.patch.object(mock_num_port1, "get_last_value", return_value=100)
        mocker.patch.object(mock_num_port1, "push_write")

        await mock_num_port1.eval_and_push_write(mock_eval_context)
        mock_num_port1.push_write.assert_not_called()

    async def test_unavailable_not_written(self, mock_num_port1, mocker):
        """Should not push anything to the write queue if the expression evaluation raises due to value being
        unavailable."""

        mock_eval_context = mocker.Mock()
        mock_num_port1._expression = mocker.Mock()
        mock_num_port1._expression.eval = mocker.AsyncMock(side_effect=ValueUnavailable)
        mocker.patch.object(mock_num_port1, "push_write")

        await mock_num_port1.eval_and_push_write(mock_eval_context)
        mock_num_port1.push_write.assert_not_called()

    @pytest.mark.parametrize("value", [complex(1, 2), 10**400])
    async def test_invalid_value_not_written(self, mock_num_port1, mocker, value):
        """Should not push anything to the write queue, nor raise, if the result can't be adapted to a port value."""

        mock_eval_context = mocker.Mock()
        mock_num_port1._expression = mocker.Mock()
        mock_num_port1._expression.eval = mocker.AsyncMock(return_value=value)
        mocker.patch.object(mock_num_port1, "push_write")

        await mock_num_port1.eval_and_push_write(mock_eval_context)
        mock_num_port1.push_write.assert_not_called()


class TestPortWriteOnlyChangedResults:
    @pytest.fixture
    def port(self, mock_num_port1, mock_num_port2, mocker):
        """Port nid1 with the expression `$nid2`; port nid2 must exist for `$nid2` to be available."""
        mock_num_port1.set_writable(True)
        mock_num_port1.set_expression("$nid2")
        mock_num_port1.set_read_value(0)
        mocker.patch.object(mock_num_port1, "push_write")
        return mock_num_port1

    @staticmethod
    async def eval_with(port: MockNumberPort, value: float | bool | None) -> None:
        port_values = {"nid2": value} if value is not None else {}
        await port.eval_and_push_write(EvalContext(port_values=port_values))

    async def test_unchanged_result_not_rewritten(self, port):
        """Should not write the same result again after the port was changed by others."""

        await self.eval_with(port, 5)
        port.push_write.assert_called_once_with(5)

        port.set_read_value(3)  # changed by others
        await self.eval_with(port, 5)
        port.push_write.assert_called_once()

    async def test_changed_result_written(self, port):
        """Should write a result that differs from the previous one and from the last value."""

        await self.eval_with(port, 5)
        port.set_read_value(3)
        await self.eval_with(port, 6)

        assert port.push_write.call_args_list == [call(5), call(6)]

    async def test_result_equal_to_last_value(self, port):
        """Should not write a result equal to the last value, but still count it as the previous result."""

        port.set_read_value(5)
        await self.eval_with(port, 5)
        port.set_read_value(3)
        await self.eval_with(port, 5)

        port.push_write.assert_not_called()

    async def test_changed_result_equal_to_last_value_not_written(self, port):
        """Should not write a changed result that the port already has."""

        await self.eval_with(port, 5)
        port.set_read_value(6)
        await self.eval_with(port, 6)

        port.push_write.assert_called_once_with(5)

    async def test_unavailable_result_keeps_previous(self, port):
        """Should keep the previous result when a result is unavailable."""

        await self.eval_with(port, 5)
        await self.eval_with(port, None)
        port.set_read_value(3)
        await self.eval_with(port, 5)

        port.push_write.assert_called_once_with(5)

    async def test_compared_after_conversion(self, mock_bool_port1, mock_num_port2, mocker):
        """Should compare results after converting them to the port's type."""

        mock_bool_port1.set_writable(True)
        mock_bool_port1.set_expression("$nid2")
        mock_bool_port1.set_read_value(False)
        mocker.patch.object(mock_bool_port1, "push_write")

        await self.eval_with(mock_bool_port1, 1)
        mock_bool_port1.set_read_value(False)
        await self.eval_with(mock_bool_port1, True)

        mock_bool_port1.push_write.assert_called_once_with(True)

    async def test_reset_by_new_expression(self, port):
        """Should forget the previous result when a different expression is set."""

        await self.eval_with(port, 5)
        port.set_read_value(3)
        await port.set_attr("expression", "ADD($nid2, 0)")
        await self.eval_with(port, 5)

        assert port.push_write.call_count == 2

    async def test_reset_by_clearing_expression(self, port):
        """Should forget the previous result when the expression is cleared, and set again."""

        await self.eval_with(port, 5)
        port.set_read_value(3)
        await port.set_attr("expression", "")
        await port.set_attr("expression", "$nid2")
        await self.eval_with(port, 5)

        assert port.push_write.call_count == 2

    async def test_same_expression_kept(self, port):
        """Should keep the previous result when the same expression is set again, as it hasn't changed."""

        await self.eval_with(port, 5)
        port.set_read_value(3)
        await port.set_attr("expression", "$nid2")
        await self.eval_with(port, 5)

        port.push_write.assert_called_once_with(5)

    async def test_reset_by_enable(self, port):
        """Should forget the previous result when the port is enabled again."""

        await self.eval_with(port, 5)
        port.set_read_value(3)
        await port.disable()
        await port.enable()
        await self.eval_with(port, 5)

        assert port.push_write.call_count == 2

    async def test_reset_at_startup(self, port, mock_num_port2, mocker):
        """Should start without a previous result when a port is loaded."""

        await self.eval_with(port, 5)
        mock_num_port2.set_writable(True)
        await mock_num_port2.from_persisted(await port.to_persisted())

        assert mock_num_port2.get_expression().update_result(5) is True  # no previous result to compare with


class TestPortLastValueDeps:
    @pytest.fixture
    def port(self, mock_num_port1, mocker):
        mock_num_port1.set_writable(True)
        mock_num_port1._write_queue.clear()
        mock_num_port1.set_read_value(3)
        mocker.patch.object(mock_num_port1, "write_value", new=mocker.AsyncMock())
        main._pending_dep_changes.clear()
        return mock_num_port1

    @staticmethod
    def last_value_flags(spy) -> int:
        return sum(1 for c in spy.call_args_list if c.args == ("$nid1",))

    def test_read_change(self, port):
        """Should flag the last and the read value when a read changes both."""

        port.set_read_value(4)

        assert main._pending_dep_changes == {"$nid1", "$nid1?"}

    def test_same_read(self, port):
        """Should flag nothing when a read gives the same value again."""

        port.set_read_value(3)

        assert main._pending_dep_changes == set()

    def test_same_read_newer_than_write(self, port):
        """Should flag only the last value when a read gives the same value again, but is newer than a write of another
        value, as that makes it the last value."""

        read_time_ms = port._last_read_value[1]
        port._last_written_value = 9, read_time_ms + 1
        port.set_last_read_value(3, read_time_ms + 2)

        assert port.get_last_value() == 3
        assert main._pending_dep_changes == {"$nid1"}

    def test_read_change_while_write_pending(self, port):
        """Should flag only the read value when a read changes while a write is pending, as the last value stays."""

        port.push_write(9)
        main._pending_dep_changes.clear()
        port.set_read_value(4)

        assert main._pending_dep_changes == {"$nid1?"}

    def test_push_write(self, port):
        """Should flag the last value when a value becomes pending."""

        port.push_write(9)

        assert main._pending_dep_changes == {"$nid1"}

    def test_push_write_of_last_value(self, port):
        """Should flag nothing when the pending value is the last value already."""

        port.push_write(3)

        assert main._pending_dep_changes == set()

    def test_drop_write_queue(self, port):
        """Should flag the last value when dropping pending values brings back an older one."""

        port.push_write(9)
        main._pending_dep_changes.clear()
        port.drop_write_queue()

        assert main._pending_dep_changes == {"$nid1"}

    async def test_completed_write(self, port, mocker):
        """Should flag the last value once, when it becomes pending, and not again when it's written."""

        spy = mocker.spy(main, "add_dep_change")
        await port.push_write_and_wait(9)

        assert self.last_value_flags(spy) == 1
        assert port.get_last_value() == 9

    async def test_failed_write(self, port, mocker):
        """Should flag the last value when it becomes pending, and again when a failed write brings back the old one."""

        port.write_value.side_effect = ValueError("nope")
        spy = mocker.spy(main, "add_dep_change")
        with pytest.raises(ValueError):
            await port.push_write_and_wait(9)

        assert self.last_value_flags(spy) == 2
        assert port.get_last_value() == 3

    @pytest.mark.parametrize("fail", [False, True])
    async def test_write_ends_with_newer_value_queued(self, port, mocker, fail):
        """Should not flag the last value when a write ends while a newer value is queued, which stays the last one."""

        first_write_started = asyncio.Event()
        end_first_write = asyncio.Event()
        second_write_started = asyncio.Event()

        async def write_value(value):
            if value == 5:
                first_write_started.set()
                await end_first_write.wait()
                if fail:
                    raise ValueError("nope")
            else:
                second_write_started.set()

        port.write_value.side_effect = write_value
        port.push_write(5)
        await first_write_started.wait()
        port.push_write(6)
        spy = mocker.spy(main, "add_dep_change")

        end_first_write.set()
        await second_write_started.wait()

        assert self.last_value_flags(spy) == 0

    async def test_unavailable_after_write_transform(self, port, mocker):
        """Should flag the last value when the write transform makes a pending value unavailable, as the old one is
        back."""

        await port.set_attr("transform_write", "unavailable")
        spy = mocker.spy(main, "add_dep_change")
        await port.push_write_and_wait(9)

        assert self.last_value_flags(spy) == 2
        assert port.get_last_value() == 3

    async def test_failed_write_transform(self, port, mocker):
        """Should flag the last value when the write transform fails, as the old value is back."""

        mocker.patch.object(port, "adapt_value_type", side_effect=ValueError("nope"))
        await port.set_attr("transform_write", "$")
        spy = mocker.spy(main, "add_dep_change")
        with pytest.raises(ValueError):
            await port.push_write_and_wait(9)

        assert self.last_value_flags(spy) == 2

    def test_tracking_flags_change(self, port):
        """Should flag `$port_id` when the last value differs after the tracked code."""

        with port._tracking_last_value():
            port._writing_value = 9

        assert main._pending_dep_changes == {"$nid1"}

    def test_tracking_ignores_same_value(self, port):
        """Should flag nothing when the tracked code leaves the last value as it was."""

        with port._tracking_last_value():
            port._writing_value = 3

        assert main._pending_dep_changes == set()

    def test_tracking_compares_only_the_ends(self, port):
        """Should flag nothing when the last value changes inside the tracked code, but ends up as it was."""

        with port._tracking_last_value():
            port._writing_value = 9
            port._writing_value = None

        assert main._pending_dep_changes == set()

    def test_stop_writing_after_write(self, port):
        """Should flag nothing when the value being written has become the last written value."""

        port._writing_value = 9
        port._last_written_value = 9, port._last_read_value[1] + 1
        port._stop_writing()

        assert port.get_pending_value() is None
        assert port.get_last_value() == 9
        assert main._pending_dep_changes == set()

    def test_stop_writing_without_write(self, port):
        """Should flag `$port_id` when the value being written goes away and the old value comes back."""

        port._writing_value = 9
        port._stop_writing()

        assert port.get_pending_value() is None
        assert port.get_last_value() == 3
        assert main._pending_dep_changes == {"$nid1"}

    def test_stop_writing_with_newer_value_queued(self, port):
        """Should flag nothing when a newer queued value stays the pending value."""

        port._writing_value = 9
        port._write_queue.append(WriteRequest(6))
        port._stop_writing()

        assert port.get_last_value() == 6
        assert main._pending_dep_changes == set()

    def test_stop_writing_with_nothing_being_written(self, port):
        """Should flag nothing when no value is being written."""

        port._stop_writing()

        assert main._pending_dep_changes == set()


class TestPortWrittenValueDeps:
    @pytest.fixture
    def port(self, mock_num_port1, mocker):
        mock_num_port1.set_writable(True)
        mocker.patch.object(mock_num_port1, "write_value", new=mocker.AsyncMock())
        return mock_num_port1

    async def test_changed_written_value(self, port):
        """Should flag `$port_id!` as changed when a write changes the last written value."""

        await port.transform_and_write_value(5)

        assert main._pending_dep_changes == {"$nid1!"}

    async def test_same_written_value(self, port):
        """Should not flag `$port_id!` when a write leaves the last written value as it was."""

        await port.transform_and_write_value(5)
        main._pending_dep_changes.clear()
        await port.transform_and_write_value(5)

        assert main._pending_dep_changes == set()

    async def test_failed_write(self, port):
        """Should not flag `$port_id!` when a write fails."""

        port.write_value.side_effect = Exception("write failed")
        with pytest.raises(Exception, match="write failed"):
            await port.transform_and_write_value(5)

        assert "$nid1!" not in main._pending_dep_changes


class TestPortGetPendingValue:
    def test_no_pending_value(self, mock_num_port1):
        """Should return `None` if there's no writing value and writing queue is empty."""

        mock_num_port1._writing_value = None
        assert mock_num_port1.get_pending_value() is None

    def test_with_queue(self, mock_num_port1):
        """Should return the most recent value from writing queue."""

        mock_num_port1._writing_value = 1
        mock_num_port1._write_queue.append(WriteRequest(2))
        mock_num_port1._write_queue.append(WriteRequest(3))
        mock_num_port1._write_queue.append(WriteRequest(4))
        assert mock_num_port1.get_pending_value() == 4

    def test_empty_queue(self, mock_num_port1):
        """Should return the currently writing value, since writing queue is empty."""

        mock_num_port1._writing_value = 1
        assert mock_num_port1.get_pending_value() == 1


class TestPortEnableDisable:
    async def test_enable_invalidates_attrs(self, mock_num_port1):
        """Should invalidate the whole attributes cache, since other attributes may be derived from `enabled`."""

        await mock_num_port1.disable()
        mock_num_port1._attrs_cache["display_name"] = "stale"

        await mock_num_port1.enable()

        assert "display_name" not in mock_num_port1._attrs_cache

    async def test_disable_invalidates_attrs(self, mock_num_port1):
        """Should invalidate the whole attributes cache, since other attributes may be derived from `enabled`."""

        await mock_num_port1.enable()
        mock_num_port1._attrs_cache["display_name"] = "stale"

        await mock_num_port1.disable()

        assert "display_name" not in mock_num_port1._attrs_cache


class TestPortGetAttr:
    async def test_unknown_attribute(self, mock_num_port1):
        """Should return `None` for an unsupported/unknown attribute."""

        assert await mock_num_port1.get_attr("unknown_attribute") is None

    async def test_cache(self, mock_num_port1, mocker):
        """Should return value from cache first, before trying any other sources."""

        class TempMockPort(type(mock_num_port1)):
            async def attr_get_display_name(self) -> str:
                return ""

            async def attr_get_default_display_name(self) -> str:
                raise AssertionError("Should not be called")

        mock_num_port2 = TempMockPort("tmp", None)
        mock_num_port2._display_name = "value1"
        mock_num_port2._attrs_cache["display_name"] = "value2"
        mocker.patch.object(mock_num_port2, "attr_get_display_name", return_value="value3")
        mocker.patch.object(mock_num_port2, "attr_get_value", return_value="value4")
        assert await mock_num_port2.get_attr("display_name") == "value2"
        mock_num_port2.attr_get_display_name.assert_not_called()
        mock_num_port2.attr_get_value.assert_not_called()

    async def test_call_attr_getter(self, mock_num_port1, mocker):
        """Should call the attribute getter method instead of returning the private property."""

        class TempMockPort(type(mock_num_port1)):
            async def attr_get_display_name(self) -> str:
                return ""

            def attr_get_sync_getter(self) -> str:
                return ""

            async def attr_is_boolean_getter(self) -> bool:
                return True

            def attr_is_sync_boolean_getter(self) -> bool:
                return True

            async def attr_get_default_display_name(self) -> str:
                raise AssertionError("Should not be called")

            def attr_get_default_sync_getter(self) -> str:
                raise AssertionError("Should not be called")

            async def attr_is_default_boolean_getter(self) -> bool:
                raise AssertionError("Should not be called")

            def attr_is_default_sync_boolean_getter(self) -> bool:
                raise AssertionError("Should not be called")

        mock_num_port2 = TempMockPort("tmp", None)
        mock_num_port2._display_name = "value1"
        mocker.patch.object(mock_num_port2, "attr_get_display_name", return_value="value2")
        mock_num_port2.invalidate_attrs()
        assert await mock_num_port2.get_attr("display_name") == "value2"
        mock_num_port2.attr_get_display_name.assert_called_once_with()

        mock_num_port2._sync_getter = "value1"
        mocker.patch.object(mock_num_port2, "attr_get_sync_getter", return_value="value2")
        mock_num_port2.invalidate_attrs()
        assert await mock_num_port2.get_attr("sync_getter") == "value2"
        mock_num_port2.attr_get_sync_getter.assert_called_once_with()

        mock_num_port2._boolean_getter = False
        mocker.patch.object(mock_num_port2, "attr_is_boolean_getter", return_value=True)
        mock_num_port2.invalidate_attrs()
        assert await mock_num_port2.get_attr("boolean_getter") is True
        mock_num_port2.attr_is_boolean_getter.assert_called_once_with()

        mock_num_port2._sync_boolean_getter = False
        mocker.patch.object(mock_num_port2, "attr_is_sync_boolean_getter", return_value=True)
        mock_num_port2.invalidate_attrs()
        assert await mock_num_port2.get_attr("sync_boolean_getter") is True
        mock_num_port2.attr_is_sync_boolean_getter.assert_called_once_with()

    async def test_read_property(self, mock_num_port1, mocker):
        """Should return the value stored in the private property, when no getter is defined and attribute is not
        cached."""

        class TempMockPort(type(mock_num_port1)):
            async def attr_get_default_display_name(self) -> str:
                raise AssertionError("Should not be called")

        mock_num_port2 = TempMockPort("tmp", None)
        mock_num_port2._display_name = "value1"
        mock_num_port2.invalidate_attrs()
        mocker.patch.object(mock_num_port2, "attr_get_value", return_value="value2")
        assert await mock_num_port2.get_attr("display_name") == "value1"
        mock_num_port2.attr_get_value.assert_not_called()

    async def test_call_attr_default_getter(self, mock_num_port1, mocker):
        """Should call the attribute *default* getter method, in the absence of any other source."""

        class TempMockPort(type(mock_num_port1)):
            async def attr_get_default_display_name(self) -> str:
                return ""

            def attr_get_default_sync_getter(self) -> str:
                return ""

            async def attr_is_default_boolean_getter(self) -> bool:
                return True

            def attr_is_default_sync_boolean_getter(self) -> bool:
                return True

        mock_num_port2 = TempMockPort("tmp", None)
        mock_num_port2._display_name = None
        mocker.patch.object(mock_num_port2, "attr_get_default_display_name", return_value="value2")
        mock_num_port2.invalidate_attrs()
        assert await mock_num_port2.get_attr("display_name") == "value2"
        mock_num_port2.attr_get_default_display_name.assert_called_once_with()

        mocker.patch.object(mock_num_port2, "attr_get_default_sync_getter", return_value="value2")
        assert await mock_num_port2.get_attr("sync_getter") == "value2"
        mock_num_port2.attr_get_default_sync_getter.assert_called_once_with()

        mocker.patch.object(mock_num_port2, "attr_is_default_boolean_getter", return_value=True)
        assert await mock_num_port2.get_attr("boolean_getter") is True
        mock_num_port2.attr_is_default_boolean_getter.assert_called_once_with()

        mocker.patch.object(mock_num_port2, "attr_is_default_sync_boolean_getter", return_value=True)
        assert await mock_num_port2.get_attr("sync_boolean_getter") is True
        mock_num_port2.attr_is_default_sync_boolean_getter.assert_called_once_with()


class TestPortSetAttr:
    async def test_unknown_attribute(self, mock_num_port1, mocker):
        """Should silently do nothing for an unsupported/unknown attribute."""

        mocker.patch.object(mock_num_port1, "attr_set_value")
        mock_num_port1.attr_set_value.assert_not_called()
        assert not hasattr(mock_num_port1, "_unknown_attribute")

    async def test_unchanged_value(self, mock_num_port1, mocker):
        """Should not do anything if supplied value is the same as existent one."""

        await mock_num_port1.set_attr("display_name", "some name")  # initial value
        mocker.patch.object(mock_num_port1, "attr_set_value")
        await mock_num_port1.set_attr("display_name", "some name")  # same value, repeated
        mock_num_port1.attr_set_value.assert_not_called()

        class TempMockPort(type(mock_num_port1)):
            async def attr_set_display_name(self, value: str) -> None:
                self._display_name = value

        mock_num_port2 = TempMockPort("tmp", None)
        await mock_num_port2.set_attr("display_name", "some name")  # initial value
        mocker.patch.object(mock_num_port2, "attr_set_display_name")
        await mock_num_port2.set_attr("display_name", "some name")  # same value
        mock_num_port2.attr_set_display_name.assert_not_called()

    async def test_unmodifiable(self, mock_num_port1):
        """Should not fail for an unmodifiable attribute, as the modifiable flag is handled elsewhere."""

        await mock_num_port1.set_attr("type", "inexistent-type")

    async def test_call_setter(self, mock_num_port1, mocker):
        """Should call the attribute setter method instead of changing the private property or calling
        `attr_set_value()`."""

        class TempMockPort(type(mock_num_port1)):
            async def attr_set_my_attribute(self, value: str) -> None:
                pass

        mock_num_port2 = TempMockPort("tmp", None)
        mock_num_port2._my_attribute = "value1"
        mocker.patch.object(mock_num_port2, "attr_set_value")
        mocker.patch.object(mock_num_port2, "attr_set_my_attribute")
        await mock_num_port2.set_attr("my_attribute", "value2")
        mock_num_port2.attr_set_value.assert_not_called()
        assert mock_num_port2._my_attribute == "value1"
        mock_num_port2.attr_set_my_attribute.assert_called_once_with("value2")

    async def test_assign_property(self, mock_num_port1, mocker):
        """Should assign private property instead of calling `attr_set_value()`."""

        mock_num_port1._my_attribute = "value1"
        mocker.patch.object(mock_num_port1, "attr_set_value")
        await mock_num_port1.set_attr("my_attribute", "value2")
        mock_num_port1.attr_set_value.assert_not_called()
        assert mock_num_port1._my_attribute == "value2"

    async def test_call_attr_set_value(self, mock_num_port1, mocker):
        """Should call `attr_set_value()`, since there's no dedicated attribute setter, nor a private property."""

        class TempMockPort(type(mock_num_port1)):
            async def attr_get_my_attribute(self) -> str:
                return "value1"

        mock_num_port2 = TempMockPort("tmp", None)
        mocker.patch.object(mock_num_port2, "attr_set_value")
        await mock_num_port2.set_attr("my_attribute", "value2")
        mock_num_port2.attr_set_value.assert_called_once_with("my_attribute", "value2")

    async def test_invalidate_cache(self, mock_num_port1, mocker):
        """Should invalidate attribute cache as well as attribute definitions cache."""

        mock_num_port1._my_attribute = "value1"
        mocker.patch.object(mock_num_port1, "invalidate_attrdefs")
        await mock_num_port1.set_attr("my_attribute", "value2")
        mock_num_port1.invalidate_attrdefs.assert_called_once()

    async def test_call_handle_attr_change(self, mock_num_port1, mocker):
        """Should call the `handle_attr_change` method."""

        mock_num_port1._my_attribute = "value1"
        mocker.patch.object(mock_num_port1, "handle_attr_change")
        await mock_num_port1.set_attr("my_attribute", "value2")
        await asyncio.sleep(0.1)
        mock_num_port1.handle_attr_change.assert_called_once_with("my_attribute", "value2")


class TestPortToJSON:
    async def test_definitions_keep_spec_fields(self, mock_num_port1, mocker):
        """Should keep every spec field of additional attrdefs, and leave out the server-only ones."""

        number_attrdef = {
            "display_name": "Number",
            "description": "A number attribute",
            "type": "number",
            "modifiable": True,
            "unit": "s",
            "min": 1,
            "max": 100,
            "integer": True,
            "step": 2,
            "choices": [{"value": 2, "display_name": "Two"}],
            "reconnect": True,
            "group": "Settings",
            "order": 5,
        }
        string_attrdef = {
            "display_name": "String",
            "description": "A string attribute",
            "type": "string",
            "modifiable": True,
            "min": 1,
            "max": 10,
            "pattern": "^[a-z]+$",
        }
        mocker.patch.object(
            mock_num_port1,
            "get_additional_attrdefs",
            return_value={
                "number_attr": dict(number_attrdef, _persisted=False),
                "string_attr": dict(string_attrdef, _internal="should_be_removed"),
            },
        )
        mock_num_port1.invalidate_attrdefs()

        result = await mock_num_port1.to_json()

        assert result["definitions"] == {"number_attr": number_attrdef, "string_attr": string_attrdef}

    async def test_definitions_resolved(self, mock_num_port1, mocker):
        """Should send definitions with the results of their callable fields, and leave out the disabled ones."""

        attrdefs = {
            "level": {"type": "number", "modifiable": lambda port: True, "min": lambda port: 3},
            "hidden": {"type": "number", "modifiable": True, "_enabled": lambda port: False},
        }
        mocker.patch.object(mock_num_port1, "ADDITIONAL_ATTRDEFS", attrdefs)
        mock_num_port1.invalidate_attrdefs()
        assert (await mock_num_port1.to_json())["definitions"] == {
            "level": {"type": "number", "modifiable": True, "min": 3}
        }

    async def test_additional_attrdefs_cached(self, mock_num_port1, mocker):
        """Should compute filtered additional attrdefs only once; subsequent calls reuse the cached object."""

        mocker.patch.object(
            mock_num_port1,
            "get_additional_attrdefs",
            return_value={
                "extra_attr": {
                    "type": "string",
                    "modifiable": True,
                    "pattern": "^.*$",
                },
            },
        )
        mock_num_port1.invalidate_attrdefs()

        result1 = await mock_num_port1.to_json()
        result2 = await mock_num_port1.to_json()

        assert result1["definitions"] is result2["definitions"]
        mock_num_port1.get_additional_attrdefs.assert_called_once()

    async def test_invalidate_attrdefs_clears_cache(self, mock_num_port1, mocker):
        """Should recompute additional attrdefs after `invalidate_attrdefs()` is called."""

        call_count = 0
        attrdefs_versions = [
            {"extra_attr": {"type": "string", "modifiable": True}},
            {"extra_attr": {"type": "number", "modifiable": False}},
        ]

        async def get_additional_attrdefs():
            nonlocal call_count
            r = attrdefs_versions[min(call_count, 1)]
            call_count += 1
            return r

        mocker.patch.object(mock_num_port1, "get_additional_attrdefs", side_effect=get_additional_attrdefs)
        mock_num_port1.invalidate_attrdefs()

        result1 = await mock_num_port1.to_json()
        mock_num_port1.invalidate_attrdefs()
        result2 = await mock_num_port1.to_json()

        assert result1["definitions"]["extra_attr"]["type"] == "string"
        assert result2["definitions"]["extra_attr"]["type"] == "number"
        assert result1["definitions"] is not result2["definitions"]


class TestLoadIter:
    async def test_yields_each_port_after_load(self, mocker):
        """Should yield each port after it's loaded (after port.load() is called)."""
        from qtoggleserver.core import ports as core_ports
        from tests.unit.qtoggleserver.mock.ports import MockBooleanPort, MockNumberPort

        mocker.patch("asyncio.Lock")

        port_args = [
            {"driver": MockBooleanPort, "port_id": "test_bool1", "value": True},
            {"driver": MockNumberPort, "port_id": "test_num1", "value": 42},
            {"driver": MockBooleanPort, "port_id": "test_bool2", "value": False},
        ]

        # Track when ports are loaded and yielded
        loaded_ports = []
        load_calls = []

        original_load = MockBooleanPort.load

        async def mock_load(self):
            load_calls.append(self.get_id())
            return await original_load(self)

        mocker.patch.object(MockBooleanPort, "load", side_effect=mock_load, autospec=True)
        mocker.patch.object(MockNumberPort, "load", side_effect=mock_load, autospec=True)

        async for port in core_ports.load_iter(port_args, trigger_add=False):
            loaded_ports.append(port.get_id())
            # At this point, port.load() should have been called for this port
            assert port.get_id() in load_calls

        # Verify all ports were yielded in order
        assert loaded_ports == ["test_bool1", "test_num1", "test_bool2"]

        # Clean up
        for port_id in ["test_bool1", "test_num1", "test_bool2"]:
            port = core_ports.get(port_id)
            if port:
                await port.remove(persisted_data=False)

    async def test_accepts_long_id(self, mocker):
        """Should accept a port id of 256 characters, as the spec allows."""
        from qtoggleserver.core import ports as core_ports
        from tests.unit.qtoggleserver.mock.ports import MockNumberPort

        mocker.patch("asyncio.Lock")
        port_id = "p" * 256

        ports = await core_ports.load([{"driver": MockNumberPort, "port_id": port_id, "value": 1}], trigger_add=False)
        try:
            assert ports[0].get_id() == port_id
        finally:
            await ports[0].remove(persisted_data=False)

    @pytest.mark.parametrize("port_id", ["p" * 257, "1abc", "has space", "a/b"])
    async def test_refuses_invalid_id(self, mocker, port_id):
        """Should refuse a port whose id doesn't follow the spec."""
        from qtoggleserver.core import ports as core_ports
        from tests.unit.qtoggleserver.mock.ports import MockNumberPort

        mocker.patch("asyncio.Lock")

        with pytest.raises(core_ports.PortLoadErrors) as e:
            await core_ports.load([{"driver": MockNumberPort, "port_id": port_id, "value": 1}], trigger_add=False)
        assert "Invalid port id" in str(e.value.errors[0])
        assert core_ports.get(port_id) is None

    async def test_trigger_add_called_when_enabled(self, mocker):
        """Should call trigger_add on each port when trigger_add=True."""
        from qtoggleserver.core import ports as core_ports
        from tests.unit.qtoggleserver.mock.ports import MockBooleanPort

        mocker.patch("asyncio.Lock")

        port_args = [
            {"driver": MockBooleanPort, "port_id": "test_trigger1", "value": True},
            {"driver": MockBooleanPort, "port_id": "test_trigger2", "value": False},
        ]

        trigger_add_calls = []

        async def mock_trigger_add(self):
            trigger_add_calls.append(self.get_id())

        mocker.patch.object(MockBooleanPort, "trigger_add", side_effect=mock_trigger_add, autospec=True)

        async for port in core_ports.load_iter(port_args, trigger_add=True):
            pass

        # trigger_add should be called for both ports
        assert trigger_add_calls == ["test_trigger1", "test_trigger2"]

        # Clean up
        for port_id in ["test_trigger1", "test_trigger2"]:
            port = core_ports.get(port_id)
            if port:
                await port.remove(persisted_data=False)

    async def test_trigger_add_not_called_when_disabled(self, mocker):
        """Should not call trigger_add on each port when trigger_add=False."""
        from qtoggleserver.core import ports as core_ports
        from tests.unit.qtoggleserver.mock.ports import MockBooleanPort

        mocker.patch("asyncio.Lock")

        port_args = [
            {"driver": MockBooleanPort, "port_id": "test_notrigger1", "value": True},
        ]

        trigger_add_mock = mocker.patch.object(MockBooleanPort, "trigger_add", autospec=True)

        async for port in core_ports.load_iter(port_args, trigger_add=False):
            pass

        # trigger_add should NOT be called
        trigger_add_mock.assert_not_called()

        # Clean up
        port = core_ports.get("test_notrigger1")
        if port:
            await port.remove(persisted_data=False)

    async def test_load_failure_not_yielded_and_removed(self, mocker):
        """A port that fails `load()` should not be yielded, added, or trigger add events."""
        from qtoggleserver.core import ports as core_ports
        from tests.unit.qtoggleserver.mock.ports import MockBooleanPort

        mocker.patch("asyncio.Lock")

        port_args = [
            {"driver": MockBooleanPort, "port_id": "test_load_ok", "value": True},
            {"driver": MockBooleanPort, "port_id": "test_load_fail", "value": False},
        ]

        original_load = MockBooleanPort.load
        trigger_add_calls: list[str] = []

        async def mock_load(self):
            if self.get_id() == "test_load_fail":
                raise RuntimeError("load failed")
            return await original_load(self)

        async def mock_trigger_add(self):
            trigger_add_calls.append(self.get_id())

        mocker.patch.object(MockBooleanPort, "load", side_effect=mock_load, autospec=True)
        mocker.patch.object(MockBooleanPort, "trigger_add", side_effect=mock_trigger_add, autospec=True)

        yielded_ids = []
        error = None
        try:
            async for port in core_ports.load_iter(port_args, trigger_add=True):
                yielded_ids.append(port.get_id())
        except core_ports.PortLoadErrors as ple:
            error = ple

        assert error is not None
        assert isinstance(error.errors[1], RuntimeError)
        assert yielded_ids == ["test_load_ok"]
        assert core_ports.get("test_load_fail") is None
        assert "test_load_fail" not in trigger_add_calls
        assert trigger_add_calls == ["test_load_ok"]

        port = core_ports.get("test_load_ok")
        if port:
            await port.remove(persisted_data=False)

    async def test_mixed_errors_still_loads_valid_ports(self, mocker):
        """Missing driver errors should be reported while valid ports still load."""
        from qtoggleserver.core import ports as core_ports
        from tests.unit.qtoggleserver.mock.ports import MockBooleanPort

        mocker.patch("asyncio.Lock")

        port_args = [
            {"port_id": "test_missing_driver", "value": True},
            {"driver": MockBooleanPort, "port_id": "test_after_error", "value": False},
        ]

        yielded_ids = []
        error = None
        try:
            async for port in core_ports.load_iter(port_args, trigger_add=False):
                yielded_ids.append(port.get_id())
        except core_ports.PortLoadErrors as ple:
            error = ple

        assert error is not None
        assert isinstance(error.errors[0], core_ports.PortLoadError)
        assert str(error.errors[0]) == "Missing port driver"
        assert yielded_ids == ["test_after_error"]

        port = core_ports.get("test_after_error")
        if port:
            await port.remove(persisted_data=False)


class TestLoad:
    async def test_basic_call(self, mocker):
        """Should load given port."""
        from qtoggleserver.core import ports as core_ports
        from tests.unit.qtoggleserver.mock.ports import MockBooleanPort

        mocker.patch("asyncio.Lock")

        # This is how existing code uses load()
        port_args = [{"driver": MockBooleanPort, "port_id": "test_compat1", "value": False}]
        ports = await core_ports.load(port_args, trigger_add=False)

        assert isinstance(ports, list)
        assert len(ports) == 1
        assert ports[0].get_id() == "test_compat1"

        # Clean up
        for port in ports:
            await port.remove(persisted_data=False)

    async def test_returns_all_ports_after_completion(self, mocker):
        """Should return all loaded ports in a list after completion."""
        from qtoggleserver.core import ports as core_ports
        from tests.unit.qtoggleserver.mock.ports import MockBooleanPort, MockNumberPort

        mocker.patch("asyncio.Lock")

        port_args = [
            {"driver": MockBooleanPort, "port_id": "test_load1", "value": True},
            {"driver": MockNumberPort, "port_id": "test_load2", "value": 99},
        ]

        ports = await core_ports.load(port_args, trigger_add=False)

        # Should return a list with all ports
        assert len(ports) == 2
        assert ports[0].get_id() == "test_load1"
        assert ports[1].get_id() == "test_load2"

        # Clean up
        for port in ports:
            await port.remove(persisted_data=False)


class TestLoadOne:
    async def test_re_raises_single_wrapped_error(self, mocker):
        """load_one should re-raise the error at index 0 from PortLoadErrors."""
        from qtoggleserver.core import ports as core_ports

        expected_error = RuntimeError("boom")
        mocker.patch("qtoggleserver.core.ports.load", side_effect=core_ports.PortLoadErrors({0: expected_error}))

        try:
            await core_ports.load_one("dummy.Class", {"port_id": "p1"})
            assert False, "Expected load_one to raise"
        except Exception as e:
            assert e is expected_error


class TestPortToPersisted:
    async def test_includes_id_and_history_timestamp(self, mock_num_port1):
        """to_persisted should always include id and history_last_timestamp."""
        mock_num_port1._history_last_timestamp = 123456

        result = await mock_num_port1.to_persisted()

        assert result["id"] == "nid1"
        assert result["history_last_timestamp"] == 123456

    async def test_includes_last_read_value(self, mock_num_port1):
        """to_persisted should include last_read_value."""
        mock_num_port1._last_read_value = (42, 1234567890)

        result = await mock_num_port1.to_persisted()

        assert result["last_read_value"] == 42
        assert "value" not in result

    async def test_last_read_value_none_when_no_last_read_value(self, mock_num_port1):
        """to_persisted should set last_read_value to None when no last_read_value."""
        mock_num_port1._last_read_value = None

        result = await mock_num_port1.to_persisted()

        assert result["last_read_value"] is None

    async def test_includes_modifiable_attrs(self, mock_num_port1, mocker):
        """to_persisted should include all modifiable attributes."""
        mocker.patch.object(mock_num_port1, "get_modifiable_attrs", return_value=["display_name", "unit", "enabled"])

        # Mock get_attr to return test values
        async def mock_get_attr(name):
            if name == "display_name":
                return "Test Port"
            elif name == "unit":
                return "V"
            elif name == "enabled":
                return True
            return None

        mocker.patch.object(mock_num_port1, "get_attr", side_effect=mock_get_attr)

        result = await mock_num_port1.to_persisted()

        assert result["display_name"] == "Test Port"
        assert result["unit"] == "V"
        assert result["enabled"] is True

    async def test_skips_none_attrs(self, mock_num_port1, mocker):
        """to_persisted should skip attributes that are None."""
        mocker.patch.object(mock_num_port1, "get_modifiable_attrs", return_value=["display_name", "unit"])

        # Mock get_attr to return None for 'unit'
        async def mock_get_attr(name):
            if name == "display_name":
                return "Test Port"
            elif name == "unit":
                return None
            return None

        mocker.patch.object(mock_num_port1, "get_attr", side_effect=mock_get_attr)

        result = await mock_num_port1.to_persisted()

        assert result["display_name"] == "Test Port"
        assert "unit" not in result

    async def test_includes_state_fields(self, mock_num_port1, mocker):
        """to_persisted should include state fields."""
        mocker.patch.object(mock_num_port1, "get_modifiable_attrs", return_value=[])
        mock_num_port1._last_read_value = (42, 1111)
        mock_num_port1._last_written_value = (43, 2222)

        result = await mock_num_port1.to_persisted()

        assert result["last_read_value"] == 42
        assert result["last_read_timestamp"] == 1111
        assert result["last_written_value"] == 43
        assert result["last_written_timestamp"] == 2222

    async def test_excludes_write_queue(self, mock_num_port1, mocker):
        """to_persisted should not include queued values, since a restart drops them, like disabling the port."""

        mocker.patch.object(mock_num_port1, "get_modifiable_attrs", return_value=[])
        mock_num_port1._write_queue.clear()
        mock_num_port1._write_queue.append(WriteRequest(44))

        assert "write_queue" not in await mock_num_port1.to_persisted()


class OutputMockPort(MockNumberPort):
    """A port that becomes writable through an attribute, like a GPIO switched to output."""

    ADDITIONAL_ATTRDEFS = {"output": {"type": "boolean", "modifiable": True}}

    def __init__(self, port_id: str) -> None:
        self._output: bool = False
        super().__init__(port_id, None)

    async def attr_is_writable(self) -> bool:
        return self._output


class TestPortFromPersisted:
    async def test_loads_writable_only_attrs_after_writable(self, mocker):
        """from_persisted should load attributes that only exist on writable ports after the ones that make the port
        writable, as they would otherwise have no definition yet."""

        mocker.patch("asyncio.Lock")
        port = OutputMockPort("oid1")

        await port.from_persisted(
            {
                "enforce_value": True,
                "expression": "ADD(1, 2)",
                "output": True,
                "write_retry_count": 3,
                "write_retry_interval": 5000,
            }
        )

        assert await port.get_attr("write_retry_count") == 3
        assert await port.get_attr("write_retry_interval") == 5000
        assert await port.get_attr("enforce_value") is True
        assert await port.get_attr("expression") == "ADD(1, 2)"

    async def test_loads_state_fields(self, mock_num_port1, mocker):
        """from_persisted should restore state fields."""
        mocker.patch.object(mock_num_port1, "write_value", new=mocker.AsyncMock())

        data = {
            "last_read_value": 12,
            "last_read_timestamp": 1001,
            "last_written_value": 34,
            "last_written_timestamp": 1002,
        }

        await mock_num_port1.from_persisted(data)

        assert mock_num_port1._last_read_value == (12, 1001)
        assert mock_num_port1._last_written_value == (34, 1002)
        mock_num_port1.write_value.assert_not_called()

    async def test_missing_timestamps_restored_as_oldest(self, mock_num_port1, mocker):
        """from_persisted should restore values without a timestamp as older than any other, not as new ones."""
        mocker.patch.object(mock_num_port1, "write_value", new=mocker.AsyncMock())

        await mock_num_port1.from_persisted({"last_read_value": 12, "last_written_value": 34})

        assert mock_num_port1._last_read_value == (12, 0)
        assert mock_num_port1._last_written_value == (34, 0)

    async def test_missing_read_timestamp_loses_to_written(self, mock_num_port1, mocker):
        """from_persisted should make a written value with a timestamp win over a read value without one."""
        mocker.patch.object(mock_num_port1, "write_value", new=mocker.AsyncMock())

        await mock_num_port1.from_persisted(
            {"last_read_value": 12, "last_written_value": 34, "last_written_timestamp": 1002}
        )

        assert mock_num_port1.get_last_value() == 34

    async def test_legacy_value_ignored(self, mock_num_port1, mocker):
        """from_persisted should ignore the old `value` field."""
        mocker.patch.object(mock_num_port1, "write_value", new=mocker.AsyncMock())
        last_read_value = mock_num_port1._last_read_value

        await mock_num_port1.from_persisted({"value": 5})

        assert mock_num_port1._last_read_value == last_read_value

    async def test_restart_like_disable_enable(self, mock_num_port1, mock_num_port2, mocker):
        """A restart should leave a port in the same state as disabling and enabling it: values kept, queue dropped."""

        mocker.patch.object(mock_num_port1, "get_modifiable_attrs", return_value=[])
        mock_num_port1._last_read_value = (12, 1001)
        mock_num_port1._last_written_value = (34, 1002)
        mock_num_port1._write_queue.append(WriteRequest(56))

        await mock_num_port2.from_persisted(await mock_num_port1.to_persisted())
        await mock_num_port1.disable()
        await mock_num_port1.enable()

        for port in (mock_num_port1, mock_num_port2):
            assert port._last_read_value == (12, 1001)
            assert port._last_written_value == (34, 1002)
            assert port.get_pending_value() is None


class TestPortWriteRetries:
    """Test that a failed write is retried as set by `write_retry_count` and `write_retry_interval`, and that the
    retry attributes only exist where retries can work."""

    @pytest.fixture
    def writable_port(self, mock_num_port1):
        mock_num_port1.set_writable(True)
        return mock_num_port1

    @staticmethod
    def fail_times(mocker, port, count: int) -> list:
        """Make the port's `write_value()` fail `count` times, then succeed."""

        calls = []

        async def write_value(value) -> None:
            calls.append(value)
            if len(calls) <= count:
                raise PortWriteError("nope")

        mocker.patch.object(port, "write_value", side_effect=write_value)
        return calls

    async def test_no_retry_by_default(self, writable_port, mocker):
        calls = self.fail_times(mocker, writable_port, 1)

        with pytest.raises(PortWriteError):
            await writable_port.transform_and_write_value(5)

        assert calls == [5]
        assert writable_port.get_last_written_value() is None

    async def test_retries_until_written(self, writable_port, mocker):
        await writable_port.set_attr("write_retry_count", 3)
        await writable_port.set_attr("write_retry_interval", 0)
        calls = self.fail_times(mocker, writable_port, 2)

        await writable_port.transform_and_write_value(5)

        assert calls == [5, 5, 5]
        assert writable_port.get_last_written_value() == 5

    async def test_gives_up_after_last_retry(self, writable_port, mocker, caplog):
        await writable_port.set_attr("write_retry_count", 2)
        await writable_port.set_attr("write_retry_interval", 0)
        calls = self.fail_times(mocker, writable_port, 10)

        with caplog.at_level(logging.WARNING), pytest.raises(PortWriteError):
            await writable_port.transform_and_write_value(5)

        assert calls == [5, 5, 5]
        assert writable_port.get_last_written_value() is None
        # A warning for each retry, and one error for the final failure
        assert [r.levelno for r in caplog.records if r.name.endswith("nid1")] == [
            logging.WARNING,
            logging.WARNING,
            logging.ERROR,
        ]

    async def test_waits_interval_and_stays_pending(self, writable_port, mocker):
        await writable_port.set_attr("write_retry_count", 1)
        await writable_port.set_attr("write_retry_interval", 500)
        self.fail_times(mocker, writable_port, 1)

        task = asyncio.create_task(writable_port.transform_and_write_value(5))
        await asyncio.sleep(0.02)
        assert not task.done()
        assert writable_port.get_pending_value() == 5

        await task
        assert writable_port.get_pending_value() is None
        assert writable_port.get_last_written_value() == 5

    async def test_transform_applied_once(self, writable_port, mocker):
        await writable_port.set_attr("write_retry_count", 2)
        await writable_port.set_attr("write_retry_interval", 0)
        await writable_port.set_attr("transform_write", "ADD($, 1)")
        calls = self.fail_times(mocker, writable_port, 2)

        await writable_port.transform_and_write_value(5)

        assert calls == [6, 6, 6]
        assert writable_port.get_last_written_value() == 5

    async def test_disable_stops_retry_wait(self, writable_port, mocker):
        await writable_port.set_attr("write_retry_count", 5)
        await writable_port.set_attr("write_retry_interval", 60000)
        calls = self.fail_times(mocker, writable_port, 10)

        task = asyncio.create_task(writable_port.transform_and_write_value(5))
        await asyncio.sleep(0.01)
        await writable_port.disable()

        with pytest.raises(PortDisabled):
            await asyncio.wait_for(task, timeout=1)
        assert calls == [5]

    async def test_new_count_applies_to_next_attempt(self, writable_port, mocker):
        await writable_port.set_attr("write_retry_count", 5)
        await writable_port.set_attr("write_retry_interval", 500)
        calls = self.fail_times(mocker, writable_port, 10)

        task = asyncio.create_task(writable_port.transform_and_write_value(5))
        await asyncio.sleep(0.02)
        await writable_port.set_attr("write_retry_count", 1)

        with pytest.raises(PortWriteError):
            await task
        assert calls == [5, 5]

    async def test_attrs_only_on_writable_ports(self, mock_num_port1):
        assert "write_retry_count" not in await mock_num_port1.get_attrs()

        mock_num_port1.set_writable(True)

        attrs = await mock_num_port1.get_attrs()
        assert attrs["write_retry_count"] == 0
        assert attrs["write_retry_interval"] == 1000

    async def test_attrs_hidden_without_write_retry(self, writable_port, mocker):
        mocker.patch.object(writable_port, "WRITE_RETRY", False)
        writable_port.invalidate_attrdefs()

        attrs = await writable_port.get_attrs()
        assert "write_retry_count" not in attrs
        assert "write_retry_interval" not in attrs

    async def test_no_retry_without_write_retry(self, writable_port, mocker):
        await writable_port.set_attr("write_retry_count", 3)
        mocker.patch.object(writable_port, "WRITE_RETRY", False)
        calls = self.fail_times(mocker, writable_port, 1)

        with pytest.raises(PortWriteError):
            await writable_port.transform_and_write_value(5)

        assert calls == [5]


class TestPortEnforceValueAttr:
    async def test_only_on_writable_ports(self, mock_num_port1):
        assert "enforce_value" not in await mock_num_port1.get_attrs()

        mock_num_port1.set_writable(True)

        assert (await mock_num_port1.get_attrs())["enforce_value"] is False

    async def test_hidden_without_enforce_value(self, mock_num_port1, mocker):
        mock_num_port1.set_writable(True)
        mocker.patch.object(mock_num_port1, "ENFORCE_VALUE", False)
        mock_num_port1.invalidate_attrdefs()

        assert "enforce_value" not in await mock_num_port1.get_attrs()

    async def test_paused_flag_persisted(self, mock_num_port1, mocker):
        """The pause after a failed write must survive a restart, or enforcing would resume with an older value."""

        mocker.patch.object(mock_num_port1, "get_modifiable_attrs", return_value=[])
        mock_num_port1._enforce_value_paused = True

        data = await mock_num_port1.to_persisted()
        mock_num_port1._enforce_value_paused = False
        await mock_num_port1.from_persisted(data)

        assert data["enforce_value_paused"] is True
        assert mock_num_port1._enforce_value_paused is True


@pytest.fixture
async def peripheral_port(mock_peripheral1) -> PeripheralPort:
    await mock_peripheral1.init_ports()
    yield mock_peripheral1.get_ports()[0]
    await mock_peripheral1.cleanup_ports(persisted_data=False)


class TestPortLastReadAttr:
    @pytest.fixture
    async def port(self, mock_num_port1, mocker) -> MockNumberPort:
        mocker.patch.object(mock_num_port1, "READ_EXPIRE", True)
        mock_num_port1.invalidate_attrdefs()
        return mock_num_port1

    async def test_hidden_by_default(self, mock_num_port1) -> None:
        assert "last_read" not in await mock_num_port1.get_attrs()

    def test_offered_by_peripheral_ports(self) -> None:
        assert PeripheralPort.READ_EXPIRE is True
        assert VirtualPort.READ_EXPIRE is False

    async def test_exposed_by_peripheral_port(self, peripheral_port) -> None:
        assert "last_read" in await peripheral_port.get_attrs()

    async def test_never_read(self, port) -> None:
        port._last_read_value = None

        assert (await port.get_attrs())["last_read"] == 0

    async def test_refreshed_without_port_update(self, port, freezer, mocker) -> None:
        trigger_update = mocker.spy(port, "trigger_update")
        port.set_next_value(5)
        await main.read_ports(ports_to_read=[port])
        first = (await port.get_attrs())["last_read"]

        freezer.tick(5)
        port.set_next_value(5)
        await main.read_ports(ports_to_read=[port])

        assert first == int(time.time()) - 5
        assert (await port.get_attrs())["last_read"] == first + 5
        trigger_update.assert_not_called()

    async def test_skipped_read_keeps_it(self, port, freezer) -> None:
        port.set_next_value(5)
        await main.read_ports(ports_to_read=[port])
        last_read = (await port.get_attrs())["last_read"]

        freezer.tick(5)
        await main.read_ports(ports_to_read=[port])  # no next value, so the read is skipped

        assert (await port.get_attrs())["last_read"] == last_read

    async def test_uses_value_time(self, port, mocker) -> None:
        """A port that offers a value it took earlier reports when the value was taken, not when it was read."""

        taken_s = int(time.time()) - 60
        mocker.patch.object(port, "get_read_value_time", return_value=taken_s * 1000)
        port.set_next_value(5)
        await main.read_ports(ports_to_read=[port])

        assert (await port.get_attrs())["last_read"] == taken_s

    async def test_restored(self, port, mocker) -> None:
        mocker.patch.object(port, "get_modifiable_attrs", return_value=[])
        port._last_read_value = (5, 1234567)
        data = await port.to_persisted()
        port._last_read_value = None

        await port.from_persisted(data)

        assert (await port.get_attrs())["last_read"] == 1234

    async def test_not_modifiable(self, port) -> None:
        with pytest.raises(core_api.APIError) as exc_info:
            await core_api_ports.set_port_attrs(port, {"last_read": 1}, ignore_extra_attrs=False)

        assert exc_info.value.code == "attribute-not-modifiable"

    async def test_ignored_on_restore(self, port, mock_persist_driver) -> None:
        last_read = (await port.get_attrs())["last_read"]

        await core_api_ports.set_port_attrs(port, {"last_read": 1}, ignore_extra_attrs=True)

        assert (await port.get_attrs())["last_read"] == last_read

    async def test_cache_kept_without_attr(self, mock_num_port1, freezer) -> None:
        """Ports that don't offer `last_read` must not rebuild their attributes on every new read second."""

        attrs = await mock_num_port1.get_attrs()
        freezer.tick(5)
        mock_num_port1.set_next_value(5)
        await main.read_ports(ports_to_read=[mock_num_port1])

        assert mock_num_port1._get_attrs_cache == attrs


class TestPortExpiresAttr:
    @pytest.fixture
    async def port(self, mock_num_port1, mocker) -> MockNumberPort:
        mocker.patch.object(mock_num_port1, "READ_EXPIRE", True)
        mock_num_port1.invalidate_attrdefs()
        mock_num_port1.set_online(True)
        return mock_num_port1

    @staticmethod
    async def run_timers() -> None:
        for _ in range(3):
            await asyncio.sleep(0)

    @staticmethod
    async def read(port: MockNumberPort, value: int = 5) -> None:
        port.set_next_value(value)
        await main.read_ports(ports_to_read=[port])

    @staticmethod
    def timer_delay(port: MockNumberPort) -> float:
        return port._expire_timer.when() - asyncio.get_running_loop().time()

    async def test_hidden_by_default(self, mock_num_port1) -> None:
        assert "expires" not in await mock_num_port1.get_attrs()

    async def test_default(self, port) -> None:
        assert (await port.get_attrs())["expires"] == 0

    async def test_never_read_is_expired(self, port) -> None:
        port._last_read_value = None
        await port.set_attr("expires", 10)

        assert await port.get_attr("online") is False

    async def test_peripheral_port_goes_offline(self, mock_peripheral1, peripheral_port, freezer) -> None:
        mock_peripheral1.set_online(True)
        await peripheral_port.enable()
        await peripheral_port.set_attr("expires", 10)
        await main.read_ports(ports_to_read=[peripheral_port])
        assert await peripheral_port.get_attr("online") is True

        freezer.tick(11)
        await self.run_timers()

        assert await peripheral_port.get_attr("online") is False

    async def test_no_effect_without_online(self, port) -> None:
        port.set_online(None)
        port._last_read_value = None
        await port.set_attr("expires", 10)

        assert "online" not in await port.get_attrs()

    async def test_zero_never_expires(self, port, freezer) -> None:
        await self.read(port)
        freezer.tick(3600)

        assert await port.get_attr("online") is True
        assert port._expire_timer is None

    async def test_expires_after_deadline(self, port, freezer) -> None:
        await port.set_attr("expires", 10)
        await self.read(port)

        freezer.tick(9.9)
        await self.run_timers()
        assert await port.get_attr("online") is True
        freezer.tick(0.2)
        await self.run_timers()
        assert await port.get_attr("online") is False

    async def test_timer_fires_port_update(self, port, freezer, mocker) -> None:
        port.attr_set_expires(10)
        await self.read(port)
        trigger_update = mocker.spy(port, "trigger_update")

        freezer.tick(11)
        await self.run_timers()

        trigger_update.assert_called_once()
        assert (await port.get_attrs())["online"] is False
        assert port._expire_timer is None

    async def test_timer_rearms_after_newer_read(self, port, freezer, mocker) -> None:
        port.attr_set_expires(10)
        await self.read(port)
        freezer.tick(6)
        await self.read(port, 6)
        trigger_update = mocker.spy(port, "trigger_update")

        freezer.tick(5)
        await self.run_timers()

        trigger_update.assert_not_called()
        assert self.timer_delay(port) == pytest.approx(5, abs=0.01)

    async def test_timer_delay_capped(self, port, freezer) -> None:
        await port.set_attr("expires", 3600)
        await self.read(port)
        assert self.timer_delay(port) == pytest.approx(600, abs=0.01)

        freezer.tick(600.01)  # a timer due exactly at the frozen time doesn't fire
        await self.run_timers()

        assert await port.get_attr("online") is True
        assert self.timer_delay(port) == pytest.approx(600, abs=0.01)

        freezer.tick(2400.01)
        await self.run_timers()

        assert await port.get_attr("online") is True
        assert self.timer_delay(port) == pytest.approx(600, abs=0.03)  # about 600 s left, so the cap no longer cuts it

    async def test_timer_min_delay(self, port, freezer) -> None:
        await self.read(port)
        freezer.tick(9.95)
        await port.set_attr("expires", 10)  # just before the deadline

        assert self.timer_delay(port) == pytest.approx(0.1)

    async def test_read_after_expiry(self, port, freezer, mocker) -> None:
        """The port must be online again before the value-change event, so that history records the new value."""

        port.attr_set_expires(10)
        await self.read(port)
        freezer.tick(11)
        await self.run_timers()

        online_on_value_change = []

        async def trigger_value_change(*args) -> None:
            online_on_value_change.append(await port.get_attr("online"))

        mocker.patch.object(port, "trigger_value_change", side_effect=trigger_value_change)
        trigger_update = mocker.spy(port, "trigger_update")
        await self.read(port, 6)
        await self.run_timers()

        assert online_on_value_change == [True]
        trigger_update.assert_called_once()
        assert self.timer_delay(port) == pytest.approx(10, abs=0.01)

    async def test_stale_read_keeps_expired(self, port, freezer, mocker) -> None:
        """A port that offers a value it took earlier stays expired if that value is already too old."""

        port._last_read_value = None
        await port.set_attr("expires", 10)
        mocker.patch.object(port, "get_read_value_time", return_value=int((time.time() - 60) * 1000))
        await self.read(port)

        assert await port.get_attr("online") is False
        assert port._expire_timer is None

    async def test_disable_cancels_timer(self, port) -> None:
        await port.set_attr("expires", 10)
        await self.read(port)

        await port.disable()

        assert port._expire_timer is None

    async def test_enable_rearms_timer(self, port) -> None:
        await port.set_attr("expires", 10)
        await self.read(port)
        await port.disable()

        await port.enable()

        assert self.timer_delay(port) == pytest.approx(10, abs=0.5)

    async def test_enable_with_stale_value(self, port, freezer) -> None:
        await port.set_attr("expires", 10)
        await self.read(port)
        await port.disable()
        freezer.tick(60)

        await port.enable()

        assert await port.get_attr("online") is False
        assert port._expire_timer is None

    async def test_raised_after_expiry(self, port, freezer, mocker) -> None:
        port.attr_set_expires(10)
        await self.read(port)
        freezer.tick(11)
        await self.run_timers()
        trigger_update = mocker.spy(port, "trigger_update")

        port.attr_set_expires(60)
        await self.run_timers()

        assert await port.get_attr("online") is True
        trigger_update.assert_called_once()
        assert self.timer_delay(port) == pytest.approx(49, abs=0.01)

    async def test_expiry_flags_value_deps(self, port, freezer, mocker) -> None:
        """The `port-update` sent on expiry must carry `online: false`, so that expressions using the value rerun."""

        port.attr_set_expires(10)
        await self.read(port)
        assert (await port.get_attrs())["online"] is True  # cache the attributes, like consumers do
        events = []

        async def trigger(event) -> None:
            await event.init_params()
            events.append(event)

        mocker.patch("qtoggleserver.core.events.trigger", side_effect=trigger)
        main._attr_change_handler._last_availability[("nid1", "online")] = True
        main._pending_dep_changes.clear()

        freezer.tick(11)
        await self.run_timers()
        assert [type(e).__name__ for e in events] == ["PortUpdate"]
        await main._attr_change_handler.process_event(events[0])

        assert events[0].get_params()["online"] is False
        assert "$nid1" in main._pending_dep_changes
        main._attr_change_handler._last_availability.clear()

    async def test_zero_cancels_timer(self, port) -> None:
        await port.set_attr("expires", 10)
        await self.read(port)

        await port.set_attr("expires", 0)

        assert port._expire_timer is None
        assert await port.get_attr("online") is True

    async def test_remove_cancels_timer(self, port) -> None:
        await port.set_attr("expires", 10)
        await self.read(port)
        timer = port._expire_timer

        await port.cleanup()

        assert timer.cancelled()
        assert port._expire_timer is None

    async def test_load_stale_value(self, port, freezer, mocker) -> None:
        """A restored value that is already too old makes the port start offline, without a port-update."""

        await port.set_attr("expires", 10)
        await self.read(port)
        data = await port.to_persisted()
        await port.disable()
        port._loaded = False
        freezer.tick(60)
        mocker.patch("qtoggleserver.persist.get", return_value=data)
        trigger_update = mocker.spy(port, "trigger_update")

        await port.load()

        assert port.is_enabled()
        assert await port.get_attr("online") is False
        assert port._expire_timer is None
        trigger_update.assert_not_called()

    async def test_load_recent_value(self, port, freezer, mocker) -> None:
        await port.set_attr("expires", 10)
        await self.read(port)
        data = await port.to_persisted()
        await port.disable()
        port._loaded = False
        freezer.tick(4)
        mocker.patch("qtoggleserver.persist.get", return_value=data)

        await port.load()

        assert await port.get_attr("online") is True
        assert self.timer_delay(port) == pytest.approx(6, abs=0.01)

    async def test_disable_no_extra_port_update(self, port, freezer, mocker) -> None:
        port.attr_set_expires(10)
        await self.read(port)
        freezer.tick(11)
        await self.run_timers()
        trigger_update = mocker.spy(port, "trigger_update")

        await port.disable()
        await self.run_timers()

        trigger_update.assert_not_called()

    async def test_failed_disable_rearms_timer(self, port, mocker) -> None:
        await port.set_attr("expires", 10)
        await self.read(port)
        mocker.patch.object(port, "handle_disable", side_effect=RuntimeError())

        with pytest.raises(RuntimeError):
            await port.disable()

        assert port.is_enabled()
        assert self.timer_delay(port) == pytest.approx(10, abs=0.5)


class TestRemove:
    @pytest.mark.parametrize(("kwargs", "permanent"), [({}, True), ({"persisted_data": False}, False)])
    async def test_permanent_follows_persisted_data(
        self, mock_num_port1, mock_persist_driver, mocker, kwargs, permanent
    ) -> None:
        spy_trigger_remove = mocker.patch.object(mock_num_port1, "trigger_remove")

        await mock_num_port1.remove(**kwargs)

        spy_trigger_remove.assert_called_once_with(permanent=permanent)

    async def test_no_event(self, mock_num_port1, mock_persist_driver, mocker) -> None:
        spy_trigger_remove = mocker.patch.object(mock_num_port1, "trigger_remove")

        await mock_num_port1.remove(trigger_event=False)

        spy_trigger_remove.assert_not_called()
        assert mock_num_port1.is_removed()

    @pytest.mark.parametrize("permanent", [True, False])
    async def test_event_params(self, mock_num_port1, mocker, permanent) -> None:
        spy_trigger = mocker.patch("qtoggleserver.core.events.trigger")

        await mock_num_port1.trigger_remove(permanent=permanent)

        event = spy_trigger.call_args.args[0]
        await event.init_params()
        assert event.get_params() == {"id": mock_num_port1.get_id(), "permanent": permanent}


class TestSensitiveAttrNotLogged:
    @pytest.mark.parametrize("fails", [False, True])
    async def test_loading(self, fails, mock_num_port1, mocker, caplog):
        """Should not write a sensitive attribute to the log when loading it, even if that fails."""

        attrdefs = {"token": {"type": "string", "modifiable": True, "sensitive": True}}
        mocker.patch.object(mock_num_port1, "ADDITIONAL_ATTRDEFS", attrdefs)
        mock_num_port1.invalidate_attrdefs()
        mock_num_port1._token = "old"
        if fails:
            mocker.patch.object(mock_num_port1, "set_attr", side_effect=ValueError("refused"))

        with caplog.at_level("DEBUG"):
            await mock_num_port1.from_persisted({"token": "the-secret"})

        assert "token" in caplog.text
        assert "the-secret" not in caplog.text
        if not fails:
            assert await mock_num_port1.get_attr("token") == "the-secret"


class TestRemoveSaves:
    @pytest.mark.parametrize("persisted_data, tag", [(False, "new"), (True, None)])
    async def test_pending_save(self, mock_num_port1, mock_persist_driver, persisted_data, tag):
        """Should save what isn't saved yet, but only if the saved data stays."""

        await mock_num_port1.set_attr("tag", "new")
        mock_num_port1.save_asap()
        await mock_num_port1.remove(persisted_data=persisted_data)

        assert (await persist.get("ports", "nid1") or {}).get("tag") == tag

    async def test_failed_save(self, mock_num_port1, mock_persist_driver, mocker):
        """Should still remove the port."""

        mocker.patch.object(mock_num_port1, "save", side_effect=OSError)
        mock_num_port1.save_asap()
        await mock_num_port1.remove(persisted_data=False)

        assert core_ports.get("nid1") is None

    @pytest.fixture
    def slow_replace(self, mocker):
        """Make saving wait for `resume`, after it sets `started`."""

        replace = persist.replace
        control = mocker.Mock(started=asyncio.Event(), resume=asyncio.Event())

        async def slow(*args):
            control.started.set()
            await control.resume.wait()
            return await replace(*args)

        mocker.patch("qtoggleserver.persist.replace", slow)
        return control

    @pytest.mark.parametrize("persisted_data", [False, True])
    async def test_running_save(self, mock_num_port1, slow_replace, persisted_data):
        """Should wait for a running save, so that it can't bring back data that was removed or has moved."""

        mock_num_port1._save_lock = asyncio.locks.Lock()  # `asyncio.Lock` is mocked
        save = asyncio.create_task(mock_num_port1.save())
        await slow_replace.started.wait()
        remove = asyncio.create_task(mock_num_port1.remove(persisted_data=persisted_data))
        await asyncio.sleep(0.01)
        assert not remove.done()
        slow_replace.resume.set()
        await asyncio.gather(save, remove)

        assert (await persist.get("ports", "nid1") is None) == persisted_data

    async def test_save_after_remove(self, mock_num_port1):
        """Should save nothing, as when the save loop gets to a port that is already gone."""

        mock_num_port1.save_asap()
        await mock_num_port1.remove()
        await mock_num_port1.save()

        assert await persist.get("ports", "nid1") is None

    async def test_change_while_saving(self, mock_num_port1, slow_replace):
        await mock_num_port1.set_attr("tag", "old")
        save = asyncio.create_task(mock_num_port1.save())
        await slow_replace.started.wait()
        await mock_num_port1.set_attr("tag", "new")
        mock_num_port1.save_asap()
        slow_replace.resume.set()
        await save

        assert mock_num_port1.is_pending_save()
        await mock_num_port1.remove(persisted_data=False)
        assert (await persist.get("ports", "nid1"))["tag"] == "new"

    async def test_failed_save_stays_pending(self, mock_num_port1, mocker):
        mocker.patch("qtoggleserver.persist.replace", side_effect=OSError)
        with pytest.raises(OSError):
            await mock_num_port1.save()

        assert mock_num_port1.is_pending_save()

    async def test_read_after_remove(self, mock_num_port1):
        """Should not wait for the value to expire, when a read ends after the port is removed."""

        await mock_num_port1.enable()
        mock_num_port1._expires = 100
        await mock_num_port1.remove(persisted_data=False)
        mock_num_port1.set_last_read_value(1, int(time.time() * 1000))

        assert mock_num_port1._expire_timer is None


class TestCancelledLoad:
    async def test_ports_unregistered(self, mocker):
        """Should forget the ports that weren't given to the caller, and keep the others."""

        loading = asyncio.Event()

        async def load(port):
            if port.get_id() == "b":
                loading.set()
                await asyncio.Event().wait()

        mocker.patch.object(MockNumberPort, "load", autospec=True, side_effect=load)
        args = [{"driver": MockNumberPort, "port_id": i, "value": None} for i in ("a", "b", "c")]
        task = asyncio.create_task(core_ports.load(args, trigger_add=False))
        await loading.wait()
        task.cancel()
        with pytest.raises(asyncio.CancelledError):
            await task

        assert [i for i in ("a", "b", "c") if core_ports.get(i)] == ["a"]
        await core_ports.get("a").remove()


class TestOldIds:
    async def test_not_exposed_when_empty(self, mock_num_port1):
        assert "old_ids" not in await mock_num_port1.get_attrs()

    async def test_persisted(self, mock_num_port1, mocker):
        mocker.patch("qtoggleserver.core.ports.time.time", return_value=1000)
        await mock_num_port1.from_persisted({"old_ids": [["a", 900], ["b", 950]]})
        assert (await mock_num_port1.get_attrs())["old_ids"] == ["a", "b"]
        assert (await mock_num_port1.to_persisted())["old_ids"] == [("a", 900), ("b", 950)]

        await mock_num_port1.reset()
        assert "old_ids" not in await mock_num_port1.get_attrs()

    async def test_expire(self, mock_num_port1, mocker):
        """Should drop each id after its time, although attributes are cached."""

        now = mocker.patch("qtoggleserver.core.ports.time.time", return_value=1000)
        await mock_num_port1.from_persisted({"old_ids": [["a", 900], ["b", 950]]})
        assert (await mock_num_port1.get_attrs())["old_ids"] == ["a", "b"]
        now.return_value = 900 + 7 * 86400
        assert (await mock_num_port1.get_attrs())["old_ids"] == ["b"]
        now.return_value = 950 + 7 * 86400
        assert "old_ids" not in await mock_num_port1.get_attrs()

    async def test_read_only(self, mock_num_port1):
        with pytest.raises(core_api.APIError, match="attribute-not-modifiable"):
            await core_api_ports.set_port_attrs(mock_num_port1, {"old_ids": ["a"]}, ignore_extra_attrs=False)

        await core_api_ports.set_port_attrs(mock_num_port1, {"old_ids": ["a"]}, ignore_extra_attrs=True)
        assert "old_ids" not in await mock_num_port1.get_attrs()
