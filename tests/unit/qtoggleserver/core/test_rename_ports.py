import pytest

from qtoggleserver import persist
from qtoggleserver.core import history as core_history
from qtoggleserver.core import port_prefixes
from qtoggleserver.core import ports as core_ports


@pytest.fixture(autouse=True)
def persist_driver(mock_persist_driver):
    mock_persist_driver.enable_samples_support()

    return mock_persist_driver


async def save(*port_ids, collection="ports"):
    """Save settings and a sample for each port, which tell its original id."""

    for i, id_ in enumerate(port_ids):
        await persist.replace(collection, id_, {"display_name": f"was {id_}"})
        await persist.save_sample("value_history", id_, i, 1.0)


async def get_names(collection="ports"):
    return {d["id"]: d["display_name"] for d in await persist.query(collection)}


async def get_sample_counts():
    counts = {}
    for d in await persist.query("value_history"):
        counts[d["oid"]] = counts.get(d["oid"], 0) + 1

    return counts


class TestRenamePorts:
    async def test_settings_and_history(self):
        await save("a.x", "a.y", "other")
        await core_ports.rename_ports({"a.x": "b.x", "a.y": "b.y"})

        assert await get_names() == {"b.x": "was a.x", "b.y": "was a.y", "other": "was other"}
        assert await get_sample_counts() == {"b.x": 1, "b.y": 1, "other": 1}

    async def test_collection(self):
        await save("a.x", collection="slave_ports")
        await core_ports.rename_ports({"a.x": "b.x"}, "slave_ports")

        assert await get_names("slave_ports") == {"b.x": "was a.x"}
        assert await get_names() == {}

    async def test_old_data_under_new_id(self):
        """Should replace the settings, but join the histories."""

        await save("a.x", "b.x")
        await core_ports.rename_ports({"a.x": "b.x"})

        assert await get_names() == {"b.x": "was a.x"}
        assert await get_sample_counts() == {"b.x": 2}

    async def test_overlapping(self):
        """Should keep the data of each port, when the new id of one is the old id of another."""

        await save("a.b.b.x", "a.b.x")
        await core_ports.rename_ports({"a.b.b.x": "a.b.x", "a.b.x": "a.x"})

        assert await get_names() == {"a.b.x": "was a.b.b.x", "a.x": "was a.b.x"}
        assert await get_sample_counts() == {"a.b.x": 1, "a.x": 1}

    async def test_overlapping_without_settings(self):
        """Should not give a port without saved settings those of the port that had its new id."""

        await save("a.b.x")
        await core_ports.rename_ports({"a.b.b.x": "a.b.x", "a.b.x": "a.x"})

        assert await get_names() == {"a.x": "was a.b.x"}

    async def test_unchanged_id(self, mock_num_port1):
        await save("nid1")
        await core_ports.rename_ports({"nid1": "nid1"})

        assert await get_names() == {"nid1": "was nid1"}

    async def test_history_fails(self, mocker):
        """Should keep the old settings, so that nothing is lost."""

        await save("a.x")
        mocker.patch.object(core_history, "rename_samples", side_effect=OSError)
        with pytest.raises(OSError):
            await core_ports.rename_ports({"a.x": "b.x"})

        assert (await get_names())["a.x"] == "was a.x"

    async def test_no_history_support(self, mocker, persist_driver):
        persist_driver._samples_supported = False
        await save("a.x")
        await core_ports.rename_ports({"a.x": "b.x"})

        assert await get_names() == {"b.x": "was a.x"}

    async def test_new_id_taken(self, mock_num_port1):
        await save("a.x", "nid1")
        with pytest.raises(core_ports.DuplicatePort):
            await core_ports.rename_ports({"a.x": "nid1"})

        assert await get_names() == {"a.x": "was a.x", "nid1": "was nid1"}

    async def test_still_loaded(self, mock_num_port1):
        """Should refuse to rename a loaded port, which would save its settings under the old id again."""

        await save("nid1")
        with pytest.raises(core_ports.PortError, match="still loaded"):
            await core_ports.rename_ports({"nid1": "a.x"})

        assert await get_names() == {"nid1": "was nid1"}

    async def test_same_new_id(self):
        await save("a.x", "b.x")
        with pytest.raises(core_ports.PortError, match="the same id"):
            await core_ports.rename_ports({"a.x": "c.x", "b.x": "c.x"})

        assert await get_names() == {"a.x": "was a.x", "b.x": "was b.x"}


class TestGetUnloadedIds:
    async def test_prefix(self):
        """Should leave out other prefixes, also a longer one that somebody else has reserved."""

        port_prefixes.reserve("a")
        port_prefixes.reserve("a.b")
        await save("a.x", "a.b.x", "a.c.x", "ab.x", "a")

        assert sorted(await core_ports.get_unloaded_ids("a")) == ["a.c.x", "a.x"]

    async def test_released_prefix(self):
        await save("a.x")

        assert await core_ports.get_unloaded_ids("a") == ["a.x"]

    async def test_loaded(self, mocker):
        """Should leave out loaded ports, such as a virtual port with the same prefix."""

        await save("a.x", "a.y")
        mocker.patch.dict(core_ports._ports_by_id, {"a.x": mocker.Mock()})

        assert await core_ports.get_unloaded_ids("a") == ["a.y"]
