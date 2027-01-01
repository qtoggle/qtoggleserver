import pytest

from qtoggleserver.core import events as core_events
from qtoggleserver.utils.ports import PortReplaceEvents


@pytest.fixture
def trigger(mocker):
    return mocker.patch("qtoggleserver.core.events.trigger")


class TestPortReplaceEvents:
    async def test_last_read_is_not_a_change(self, mock_num_port1, trigger, mocker):
        """Should not send an update just because the port was read in the meantime."""

        mocker.patch.object(mock_num_port1, "to_json", side_effect=[{"id": "nid1", "last_read": n} for n in (1, 2)])
        replace_events = await PortReplaceEvents.remember([mock_num_port1])
        mocker.patch.object(mock_num_port1, "get_id", return_value="new")
        replace_events.set_new_ids({"nid1": "new"})
        await replace_events.trigger_removed()
        await replace_events.trigger_loaded(mock_num_port1)

        assert [type(c.args[0]) for c in trigger.await_args_list] == [core_events.PortRename]

    async def test_not_loaded_while_loading(self, mock_num_port1, trigger):
        """Should leave a port that is still loading to its own `trigger_loaded()`."""

        replace_events = await PortReplaceEvents.remember([])
        replace_events.set_new_ids({"old": "nid1"})
        await replace_events.trigger_removed()
        await replace_events.trigger_not_loaded()
        trigger.assert_not_awaited()

        await replace_events.trigger_loaded(mock_num_port1)
        assert [type(c.args[0]) for c in trigger.await_args_list] == [core_events.PortRename, core_events.PortAdd]

    async def test_not_loaded(self, mock_num_port1, trigger):
        """Should tell that the port was renamed, and then that it is gone, while the old port keeps its id."""

        await mock_num_port1.get_attrs()
        replace_events = await PortReplaceEvents.remember([mock_num_port1])
        replace_events.set_new_ids({"nid1": "new"})
        await replace_events.trigger_removed()
        trigger.assert_not_awaited()
        await replace_events.trigger_not_loaded()

        rename, remove = [c.args[0] for c in trigger.await_args_list]
        assert await rename.make_params() == {"id": "nid1", "new_id": "new"}
        assert await remove.make_params() == {"id": "new", "permanent": False}
        assert (await remove.get_port().get_attrs())["id"] == "new"
        assert (mock_num_port1.get_id(), (await mock_num_port1.get_attrs())["id"]) == ("nid1", "nid1")

    async def test_not_loaded_without_new_ids(self, mock_num_port1, trigger):
        replace_events = await PortReplaceEvents.remember([mock_num_port1])
        await replace_events.trigger_not_loaded()

        assert [await c.args[0].make_params() for c in trigger.await_args_list] == [{"id": "nid1", "permanent": False}]
