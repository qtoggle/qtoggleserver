import copy

import pytest

from qtoggleserver import persist
from qtoggleserver.core import ports as core_ports
from qtoggleserver.core import references as core_references
from qtoggleserver.frontend import references
from qtoggleserver.frontend.events import DashboardUpdateEvent, FrontendSettingsUpdateEvent


@pytest.fixture(autouse=True)
def trigger(mocker):
    mocker.patch.object(core_references, "_handlers", [])
    references.init()

    return mocker.patch("qtoggleserver.core.events.trigger")


PANELS = [
    {
        "type": "group",
        "name": "a.x",
        "children": [
            {
                "type": "panel",
                "name": "Panel",
                "widgets": [
                    {"type": "OnOffButton", "config": {"portId": "a.x", "label": "a.x"}},
                    {"type": "PieChart", "config": {"portIds": ["a.b.x", "a.x", ""], "labels": ["", ""]}},
                ],
            }
        ],
    },
    {"type": "panel", "name": "Empty"},
]


class TestDashboard:
    async def test_widgets(self, trigger):
        """Should replace the ids in widgets, at any depth, and nothing else."""

        await persist.set_value("dashboard_panels", copy.deepcopy(PANELS))
        await core_ports.rename_ports({"a.x": "b.x", "a.b.x": "a.x"})

        expected = copy.deepcopy(PANELS)
        widgets = expected[0]["children"][0]["widgets"]
        widgets[0]["config"]["portId"] = "b.x"
        widgets[1]["config"]["portIds"] = ["a.x", "b.x", ""]
        assert await persist.get_value("dashboard_panels") == expected
        event = trigger.call_args.args[0]
        assert isinstance(event, DashboardUpdateEvent)
        assert event.panels == expected

    async def test_unrelated(self, trigger):
        await persist.set_value("dashboard_panels", copy.deepcopy(PANELS))
        await core_ports.rename_ports({"c": "d"})

        assert await persist.get_value("dashboard_panels") == PANELS
        trigger.assert_not_called()


class TestGroups:
    @pytest.mark.parametrize(
        "new_ids, old, new",
        [
            ({"a.x": "b.x"}, {"a": "A", "c": "C"}, {"b": "A", "c": "C"}),
            ({"a.s.x": "b.s.x"}, {"a": "A", "a.s": "S"}, {"b": "A", "b.s": "S"}),
            ({"a.s.x": "a.t.x"}, {"a": "A", "a.s": "S"}, {"a": "A", "a.t": "S"}),
            ({"a.x": "a.b.x"}, {"a": "A"}, {"a.b": "A"}),
            ({"a.x": "b.x"}, {"a": "A", "b": "B"}, {"b": "B"}),
            ({"a.x": "x", "y": "c.y"}, {"a": "A"}, {"a": "A"}),
            ({"a.x": "a.y"}, {"a": "A"}, {"a": "A"}),
        ],
    )
    async def test_names(self, new_ids, old, new, trigger):
        def make(groups):
            return {"other": 1, "port_groups": {k: {"display_name": v} for k, v in groups.items()}}

        await persist.set_value("frontend_settings", make(old))
        await core_ports.rename_ports(new_ids)

        assert await persist.get_value("frontend_settings") == make(new)
        if new != old:
            assert isinstance(trigger.call_args.args[0], FrontendSettingsUpdateEvent)
        else:
            trigger.assert_not_called()

    async def test_group_still_in_use(self, mocker):
        """Should keep the old name too, if other ports are still in the group."""

        await persist.set_value("frontend_settings", {"port_groups": {"a": {"display_name": "A"}}})
        mocker.patch.dict(core_ports._ports_by_id, {"a.virtual": mocker.Mock(get_id=lambda: "a.virtual")})
        await core_ports.rename_ports({"a.x": "b.x"})

        groups = (await persist.get_value("frontend_settings"))["port_groups"]
        assert groups == {"a": {"display_name": "A"}, "b": {"display_name": "A"}}

    async def test_joined_group(self, mocker):
        """Should not give the name to a group that has other ports already."""

        await persist.set_value("frontend_settings", {"port_groups": {"a": {"display_name": "A"}}})
        mocker.patch.dict(core_ports._ports_by_id, {"b.virtual": mocker.Mock(get_id=lambda: "b.virtual")})
        await core_ports.rename_ports({"a.x": "b.x"})

        assert await persist.get_value("frontend_settings") == {"port_groups": {}}


class TestPrefs:
    async def test_chart_options(self):
        """Should move the options of each user, and leave the filters of the list, which are next to them."""

        await persist.replace(
            "frontend_prefs",
            "admin",
            {
                "ports": {
                    "filter_type": "number",
                    "a": {
                        "x": {"history_chart": {"min": 1}},
                        "b": {"x": {"history_chart": {"min": 2}}},
                        "keep": {"history_chart": {"min": 3}},
                    },
                    "gone": {"x": {"history_chart": {"min": 4}}},
                },
                "devices": {"a": 1},
            },
        )
        await persist.replace("frontend_prefs", "viewer", {"ports": {"filter_type": "boolean"}})
        await core_ports.rename_ports({"a.x": "b.x", "a.b.x": "a.x", "gone.x": "filter_x", "none.x": "none.y"})

        assert await persist.get("frontend_prefs", "admin") == {
            "id": "admin",
            "ports": {
                "filter_type": "number",
                "a": {"x": {"history_chart": {"min": 2}}, "keep": {"history_chart": {"min": 3}}},
                "b": {"x": {"history_chart": {"min": 1}}},
                "filter_x": {"history_chart": {"min": 4}},
            },
            "devices": {"a": 1},
        }
        assert (await persist.get("frontend_prefs", "viewer"))["ports"] == {"filter_type": "boolean"}
