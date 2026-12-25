from qtoggleserver.core import attrdefs as core_attrdefs
from qtoggleserver.lib.filter_event_handler import FILTER_ATTRDEF
from qtoggleserver.lib.filter_migration import convert_filter
from qtoggleserver.utils import json as json_utils


class TestConvertFilter:
    def test_all_keys(self):
        """Should convert each kind of key, into a filter that is valid."""

        result = convert_filter(
            {
                "type": ["value-change", "port-update"],
                "expression": "GT($nid1, 50)",
                "port_id": ["nid1", "nid2"],
                "port_value": [1, None],
                "port_value_transition": ["any", None],
                "port_display_name": "p",
                "port_enabled_transition": [False, True],
                "device_name": "d",
                "device_low_battery_transition": ["any", "any"],
                "slave_name": "s1",
                "slave_online": True,
                "slave_online_transition": [True, "any"],
            }
        )

        assert result == {
            "type": ["value-change", "port-update"],
            "expression": "GT($nid1, 50)",
            "port": {
                "id": ["nid1", "nid2"],
                "value": [1, None],
                "value_transition": {"to": None},
                "attrs": {"display_name": "p"},
                "attr_transitions": {"enabled": {"from": False, "to": True}},
            },
            "device": {"attrs": {"name": "d"}, "attr_transitions": {"low_battery": {}}},
            "slave": {"name": "s1", "attrs": {"online": True}, "attr_transitions": {"online": {"from": True}}},
        }
        assert json_utils.find_schema_error(result, core_attrdefs.to_schema(FILTER_ATTRDEF)) is None

    def test_value_expression(self):
        """Should tell a value expression from a value."""

        assert convert_filter({"port_value": "MUL($nid1, 10)"}) == {"port": {"value_expression": "MUL($nid1, 10)"}}

    def test_keys_without_effect(self):
        """Should drop what older versions ignored."""

        assert convert_filter({"typ": "value-change", "type": [], "expression": True, "port_": 1}) == {}
