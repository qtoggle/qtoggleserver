import asyncio

from unittest import mock

import pytest

from qtoggleserver import persist
from qtoggleserver.core import events as core_events
from qtoggleserver.core import history as core_history


@pytest.fixture
def mock_save_sample(mocker):
    return mocker.patch("qtoggleserver.persist.save_sample")


class TestSaveSample:
    async def test_saved(self, mock_num_port1, mock_save_sample) -> None:
        mock_num_port1.set_read_value(5)

        await core_history.save_sample(mock_num_port1, 1000)

        mock_save_sample.assert_called_once_with("value_history", "nid1", 1000, 5.0)

    async def test_saved_when_online(self, mock_num_port1, mock_save_sample) -> None:
        mock_num_port1.set_read_value(5)
        mock_num_port1.set_online(True)

        await core_history.save_sample(mock_num_port1, 1000)

        mock_save_sample.assert_called_once()

    async def test_skipped_when_offline(self, mock_num_port1, mock_save_sample) -> None:
        mock_num_port1.set_read_value(5)
        mock_num_port1.set_online(False)

        await core_history.save_sample(mock_num_port1, 1000)

        mock_save_sample.assert_not_called()

    async def test_skipped_when_unavailable(self, mock_num_port1, mock_save_sample) -> None:
        await core_history.save_sample(mock_num_port1, 1000)

        mock_save_sample.assert_not_called()


class TestValueChangeSample:
    """Test the samples saved on value change (`history_interval` set to `-1`), which bypass the sampling task."""

    @pytest.fixture(autouse=True)
    def real_date_time(self, mocker) -> mock.Mock:
        return mocker.patch("qtoggleserver.system.date.has_real_date_time", return_value=True)

    async def test_time_and_value_of_event(self, mock_num_port1, mock_save_sample, mocker) -> None:
        """Should save what the event tells, even if the port has another value by the time it is handled."""

        mocker.patch.object(mock_num_port1, "get_history_interval", return_value=-1)
        mock_num_port1.set_read_value(6)
        event = core_events.ValueChange(4, 5, mock_num_port1, timestamp=1234.5)

        await core_history.HistoryEventHandler().process_event(event)

        mock_save_sample.assert_called_once_with("value_history", "nid1", 1234500, 5.0)
        assert mock_num_port1.get_history_last_timestamp() == 1234500

    async def test_skipped_when_unavailable(self, mock_num_port1, mock_save_sample, mocker) -> None:
        mocker.patch.object(mock_num_port1, "get_history_interval", return_value=-1)
        mock_num_port1.set_read_value(6)

        await core_history.HistoryEventHandler().process_event(core_events.ValueChange(4, None, mock_num_port1))

        mock_save_sample.assert_not_called()

    async def test_skipped_without_real_date_time(
        self, mock_num_port1, mock_save_sample, mocker, real_date_time
    ) -> None:
        mocker.patch.object(mock_num_port1, "get_history_interval", return_value=-1)
        real_date_time.return_value = False

        await core_history.HistoryEventHandler().process_event(core_events.ValueChange(4, 5, mock_num_port1))

        mock_save_sample.assert_not_called()

    async def test_saved_when_online(self, mock_num_port1, mock_save_sample, mocker) -> None:
        mocker.patch.object(mock_num_port1, "get_history_interval", return_value=-1)
        mock_num_port1.set_read_value(5)
        mock_num_port1.set_online(True)

        await core_history.HistoryEventHandler().process_event(core_events.ValueChange(4, 5, mock_num_port1))

        mock_save_sample.assert_called_once()

    async def test_skipped_when_offline(self, mock_num_port1, mock_save_sample, mocker) -> None:
        mocker.patch.object(mock_num_port1, "get_history_interval", return_value=-1)
        mock_num_port1.set_read_value(5)
        mock_num_port1.set_online(False)

        await core_history.HistoryEventHandler().process_event(core_events.ValueChange(4, 5, mock_num_port1))

        mock_save_sample.assert_not_called()


class TestRenameSamples:
    @pytest.fixture(autouse=True)
    def clean_module(self, mocker, mock_persist_driver) -> None:
        mocker.patch.object(core_history, "_samples_cache", {})
        mocker.patch.object(core_history, "_pending_remove_samples", [])
        mocker.patch.object(core_history, "_pending_remove_samples_lock", asyncio.Lock())

    async def test_pending_removal(self, mock_num_port1, mock_num_port2) -> None:
        """Should first remove what waits to be removed from the new id, but keep the moved samples."""

        await persist.save_sample("value_history", "old", 1000, 1.0)
        await persist.save_sample("value_history", "nid1", 2000, 2.0)
        await core_history.remove_samples([mock_num_port1, mock_num_port2], background=True)

        await core_history.rename_samples({"old": "nid1"})

        assert list(await core_history.get_samples_slice(mock_num_port1)) == [(1000, 1)]
        assert core_history._pending_remove_samples == [(mock_num_port2, None, None)]

    async def test_cache(self, mock_num_port1) -> None:
        """Should forget the samples cached for the new id."""

        assert list(await core_history.get_samples_by_timestamp(mock_num_port1, [1500])) == [None]
        await persist.save_sample("value_history", "old", 1000, 1.0)

        await core_history.rename_samples({"old": "nid1"})

        samples = await core_history.get_samples_by_timestamp(mock_num_port1, [1500])
        assert list(samples) == [{"value": 1, "timestamp": 1500}]


class TestPendingRemovals:
    """Test what happens while the janitor runs the scheduled removals."""

    @pytest.fixture(autouse=True)
    def clean_module(self, mocker, mock_persist_driver) -> None:
        mocker.patch.object(core_history, "_samples_cache", {})
        mocker.patch.object(core_history, "_pending_remove_samples", [])
        mocker.patch.object(core_history, "_pending_remove_samples_lock", asyncio.Lock())
        mocker.patch.object(core_history.settings.core, "history_janitor_interval", 0.001)
        mocker.patch("qtoggleserver.system.date.has_real_date_time", return_value=True)
        mocker.patch("qtoggleserver.core.ports.get_all", return_value=[])

    @pytest.fixture
    def removal(self, mocker) -> mock.Mock:
        """Make removals wait for `resume`, after they set `started`."""

        remove_samples = persist.remove_samples
        control = mock.Mock(started=asyncio.Event(), resume=asyncio.Event(), error=None)

        async def slow_remove_samples(*args) -> int:
            control.started.set()
            await control.resume.wait()
            if control.error:
                error, control.error = control.error, None
                raise error
            return await remove_samples(*args)

        control.remove = mocker.patch("qtoggleserver.persist.remove_samples", side_effect=slow_remove_samples)
        return control

    @pytest.fixture
    async def janitor(self, removal, mock_num_port1, mock_num_port2) -> asyncio.Task:
        await core_history.remove_samples([mock_num_port1, mock_num_port2], background=True)
        task = asyncio.create_task(core_history.janitor_task())
        await asyncio.wait_for(removal.started.wait(), 5)
        yield task
        task.cancel()
        await task

    @staticmethod
    async def wait_done() -> None:
        async with asyncio.timeout(5):
            while core_history._pending_remove_samples:
                await asyncio.sleep(0.001)

    async def test_rename_waits(self, janitor, removal, mock_num_port1, mock_num_port2) -> None:
        """Should move samples only after the removal is done, and keep them."""

        await persist.save_sample("value_history", "old1", 1000, 1.0)
        await persist.save_sample("value_history", "old2", 1000, 2.0)

        rename = asyncio.create_task(core_history.rename_samples({"old1": "nid1", "old2": "nid2"}))
        await asyncio.sleep(0.01)
        assert not rename.done()
        removal.resume.set()
        await asyncio.wait_for(rename, 5)

        removal.remove.assert_called_once_with("value_history", ["nid1", "nid2"], None, None)
        assert list(await core_history.get_samples_slice(mock_num_port1)) == [(1000, 1)]
        assert list(await core_history.get_samples_slice(mock_num_port2)) == [(1000, 2)]

    async def test_scheduled_meanwhile(self, janitor, removal, mock_bool_port1) -> None:
        """Should not forget a removal scheduled while others are running."""

        await core_history.remove_samples([mock_bool_port1], background=True)
        removal.resume.set()
        await self.wait_done()

        removal.remove.assert_called_with("value_history", [mock_bool_port1.get_id()], None, None)

    async def test_retried_after_error(self, janitor, removal) -> None:
        removal.error = Exception("storage error")
        removal.resume.set()
        await self.wait_done()

        assert removal.remove.call_args_list == [mock.call("value_history", ["nid1", "nid2"], None, None)] * 2
