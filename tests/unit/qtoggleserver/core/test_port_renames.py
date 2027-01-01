import pytest

from qtoggleserver.core import events as core_events
from qtoggleserver.core.port_renames import PortRenames


@pytest.fixture
def trigger(mocker):
    return mocker.patch("qtoggleserver.core.events.trigger")


class TestPortRenames:
    async def test_last_read_is_not_a_change(self, mock_num_port1, trigger, mocker):
        """Should not send an update just because the port was read in the meantime."""

        mocker.patch.object(mock_num_port1, "to_json", side_effect=[{"id": "nid1", "last_read": n} for n in (1, 2)])
        port_renames = await PortRenames.create([mock_num_port1])
        mocker.patch.object(mock_num_port1, "get_id", return_value="new")
        port_renames.confirm({"nid1": "new"})
        await port_renames.announce(mock_num_port1)

        assert [type(c.args[0]) for c in trigger.await_args_list] == [core_events.PortRename]

    async def test_finish_while_loading(self, mock_num_port1, trigger):
        """Should leave a port that is still loading to its own `announce()`."""

        port_renames = await PortRenames.create([])
        port_renames.confirm({"old": "nid1"})
        await port_renames.finish()
        trigger.assert_not_awaited()

        await port_renames.announce(mock_num_port1)
        assert [type(c.args[0]) for c in trigger.await_args_list] == [core_events.PortRename, core_events.PortAdd]
