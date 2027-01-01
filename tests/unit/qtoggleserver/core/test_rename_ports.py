import pytest

from qtoggleserver import persist
from qtoggleserver.conf import settings
from qtoggleserver.core import history as core_history
from qtoggleserver.core import port_prefixes
from qtoggleserver.core import ports as core_ports
from qtoggleserver.core import references as core_references
from qtoggleserver.slaves import devices as slaves_devices
from qtoggleserver.utils import expressions as expressions_utils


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
    return {d["id"]: d["display_name"] for d in await persist.query(collection) if "display_name" in d}


async def get_old_ids(collection="ports"):
    return {d["id"]: [id_ for id_, _ in d["old_ids"]] for d in await persist.query(collection)}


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
        assert await get_old_ids() == {"a.x": ["a.b.x"], "a.b.x": ["a.b.b.x"]}

    async def test_old_ids(self, mocker):
        """Should add each old id to the list, and leave out those that are too old or too many."""

        now = mocker.patch("qtoggleserver.core.ports.time.time", return_value=1000000)
        await save("p0")
        for i in range(25):
            await core_ports.rename_ports({f"p{i}": f"p{i + 1}"})
        assert await get_old_ids() == {"p25": [f"p{i}" for i in range(5, 25)]}

        now.return_value += 7 * 86400
        await core_ports.rename_ports({"p25": "x"})
        assert await get_old_ids() == {"x": ["p25"]}

        mocker.patch.object(settings.core, "old_port_ids_retention", 0)
        await core_ports.rename_ports({"x": "y"})
        assert await get_old_ids() == {"y": []}

    async def test_old_ids_after_rename_back(self):
        """Should list each old id once, where it was last used, and never the current one."""

        await save("a")
        for old_id, new_id in (("a", "b"), ("b", "c"), ("c", "b"), ("b", "a")):
            await core_ports.rename_ports({old_id: new_id})

        assert await get_old_ids() == {"a": ["c", "b"]}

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


class TestRenameHandlers:
    async def test_called_after_move(self, mocker):
        """Should call all handlers, even if one fails, when the data has moved."""

        seen = []

        async def failing(new_ids):
            raise OSError

        async def handler(new_ids):
            seen.append((new_ids.port_ids, await get_names()))

        mocker.patch.object(core_references, "_handlers", [])
        for h in (failing, handler, handler):
            core_references.add_handler(h)
        await save("a.x")
        await core_ports.rename_ports({"a.x": "b.x", "same": "same"})

        assert seen == [({"a.x": "b.x"}, {"b.x": "was a.x"})]


class TestRenameInExpressions:
    async def test_loaded_port(self, mock_num_port1, mocker):
        mock_num_port1.set_writable(True)
        await mock_num_port1.set_attr("expression", "ADD($a.x, 1)")
        assert await mock_num_port1.get_attr("expression") == "ADD($a.x, 1)"
        expression = mock_num_port1.get_expression()
        trigger_update = mocker.patch.object(mock_num_port1, "trigger_update")
        assert expressions_utils.get_deps_map()["$a.x"] == [mock_num_port1]
        await persist.replace("ports", "nid1", {"expression": "$a.x"})

        await core_ports.rename_ports({"a.x": "b.x"})

        assert (await persist.get("ports", "nid1"))["expression"] == "$a.x"  # saved along with the rest, later
        assert mock_num_port1.get_expression() is expression
        assert await mock_num_port1.get_attr("expression") == "ADD($b.x, 1)"
        assert expressions_utils.get_deps_map()["$b.x"] == [mock_num_port1]
        assert mock_num_port1.is_pending_save()
        trigger_update.assert_called_once()

    async def test_unrelated_port(self, mock_num_port1, mocker):
        mock_num_port1.set_writable(True)
        await mock_num_port1.set_attr("expression", "ADD($a.y, 1)")
        trigger_update = mocker.patch.object(mock_num_port1, "trigger_update")

        await core_ports.rename_ports({"a.x": "b.x"})

        trigger_update.assert_not_called()

    async def test_saved(self):
        """Should also replace the ids in the renamed ports themselves, and go on after a broken expression."""

        for id_, expression in {"p": "$a.x(", "q": "$a.x", "a.x": "NOT($a.y)", "a.y": ""}.items():
            await persist.replace("ports", id_, {"expression": expression, "tag": id_})

        await core_ports.rename_ports({"a.x": "b.x", "a.y": "b.y"})

        records = {d["id"]: (d["expression"], d["tag"]) for d in await persist.query("ports")}
        assert records == {"p": ("$a.x(", "p"), "q": ("$b.x", "q"), "b.x": ("NOT($b.y)", "a.x"), "b.y": ("", "a.y")}

    async def test_loading_port(self, mock_num_port1, mocker):
        """Should replace the ids in what is saved for a port that is there, but not loaded yet."""

        mocker.patch.object(mock_num_port1, "_loaded", False)
        await persist.replace("ports", "nid1", {"expression": "$a.x"})

        await core_ports.rename_ports({"a.x": "b.x"})

        assert (await persist.get("ports", "nid1"))["expression"] == "$b.x"

    async def test_port_loads_meanwhile(self, mock_num_port1, mocker):
        """Should not miss a port that has read its old expression before it was replaced."""

        mock_num_port1.set_writable(True)
        mocker.patch.object(mock_num_port1, "_loaded", False)
        trigger_update = mocker.patch.object(mock_num_port1, "trigger_update")
        await persist.replace("ports", "nid1", {"expression": "$a.x"})
        query = persist.query

        async def slow_query(*args, **kwargs):
            records = list(await query(*args, **kwargs))
            await mock_num_port1.load()
            return records

        mocker.patch("qtoggleserver.persist.query", slow_query)
        await core_references.replace(core_references.Renames({"a.x": "b.x"}))

        assert await mock_num_port1.get_attr("expression") == "$b.x"
        assert mock_num_port1.is_pending_save()
        trigger_update.assert_called_once()

    async def test_no_update_before_add(self, mock_num_port1, mocker):
        """Should not tell consumers about a port that they don't know yet."""

        mock_num_port1.set_writable(True)
        await mock_num_port1.set_attr("expression", "$a.x")
        mocker.patch.object(mock_num_port1, "_loaded", False)
        trigger_update = mocker.patch.object(mock_num_port1, "trigger_update")

        await core_ports.rename_ports({"a.x": "b.x"})

        assert await mock_num_port1.get_attr("expression") == "$b.x"
        trigger_update.assert_not_called()

    async def test_new_id_was_an_old_one(self, mock_num_port1):
        """Should replace each id only once, also when slaves look for ports, too."""

        await slaves_devices.load()
        mock_num_port1.set_writable(True)
        await mock_num_port1.set_attr("expression", "ADD($a.x, $a.b.x)")

        await core_ports.rename_ports({"a.x": "b.x", "a.b.x": "a.x"})

        assert await mock_num_port1.get_attr("expression") == "ADD($b.x, $a.x)"

    async def test_saved_by_slaves(self, mocker):
        mocker.patch.object(core_references, "_handlers", [])
        await slaves_devices.load()
        await persist.replace("slave_ports", "hub.x", {"expression": "$a.x"})

        await core_ports.rename_ports({"a.x": "b.x"})

        assert (await persist.get("slave_ports", "hub.x"))["expression"] == "$b.x"
