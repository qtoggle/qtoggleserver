import pytest

from qtoggleserver.core import api as core_api
from qtoggleserver.core.api import schema as core_api_schema
from qtoggleserver.slaves.api import schema as slaves_api_schema
from qtoggleserver.web.base import SESSION_ID_RE


REVERSE = {
    "enabled": False,
    "scheme": "http",
    "host": "consumer.example.com",
    "port": 80,
    "path": "/reverse",
    "device_id": "device1",
    "timeout": 60,
}
SEQUENCE = {"values": [1, 0], "delays": [100, 0], "repeat": 1}
SLAVE = {"scheme": "http", "host": "slave.local", "port": 80, "path": "/"}


def assert_invalid(params: dict, schema: dict, field: str) -> None:
    with pytest.raises(core_api.APIError, match="invalid-field") as e:
        core_api_schema.validate(params, schema)
    assert e.value.params == {"field": field}


class TestNumberLimits:
    @pytest.mark.parametrize("port", [0, 65536])
    def test_reverse_port_out_of_range(self, port) -> None:
        assert_invalid(dict(REVERSE, port=port), core_api_schema.PATCH_REVERSE, "port")

    @pytest.mark.parametrize("port", [1, 65535])
    def test_reverse_port_in_range(self, port) -> None:
        core_api_schema.validate(dict(REVERSE, port=port), core_api_schema.PATCH_REVERSE)

    def test_sequence_delay_out_of_range(self) -> None:
        assert_invalid(dict(SEQUENCE, delays=[100, 60001]), core_api_schema.PATCH_PORT_SEQUENCE, "delays")

    def test_sequence_repeat_out_of_range(self) -> None:
        assert_invalid(dict(SEQUENCE, repeat=65536), core_api_schema.PATCH_PORT_SEQUENCE, "repeat")

    def test_slave_port_out_of_range(self) -> None:
        assert_invalid(dict(SLAVE, port=0), slaves_api_schema.POST_SLAVE_DEVICES, "port")

    def test_slave_poll_interval_out_of_range(self) -> None:
        assert_invalid({"poll_interval": 86401}, slaves_api_schema.PATCH_SLAVE_DEVICE, "poll_interval")


class TestReverseDeviceId:
    @pytest.mark.parametrize("device_id", ["device1", "_dev.ice-1", "d" * 64])
    def test_valid(self, device_id) -> None:
        core_api_schema.validate(dict(REVERSE, device_id=device_id), core_api_schema.PATCH_REVERSE)

    @pytest.mark.parametrize("device_id", ["a!!", "1device", "d" * 65, ""])
    def test_invalid(self, device_id) -> None:
        assert_invalid(dict(REVERSE, device_id=device_id), core_api_schema.PATCH_REVERSE, "device_id")


class TestSessionId:
    @pytest.mark.parametrize("session_id", ["abc123", "qtoggleserverui-0a1b2c3d", "a" * 64])
    def test_valid(self, session_id) -> None:
        assert SESSION_ID_RE.fullmatch(session_id)

    @pytest.mark.parametrize("session_id", ["abc!!!", "my_hub-1234", "a" * 65])
    def test_invalid(self, session_id) -> None:
        assert not SESSION_ID_RE.fullmatch(session_id)


class TestErrors:
    SCHEMA = {
        "type": "object",
        "properties": {
            "count": {"type": "integer"},
            "level": {"type": "number"},
            "items": {"type": "array", "items": {"type": "object", "properties": {"x": {"type": "integer"}}}},
        },
        "additionalProperties": False,
        "required": ["count"],
    }

    def test_missing(self) -> None:
        with pytest.raises(core_api.APIError, match="missing-field") as e:
            core_api_schema.validate({}, self.SCHEMA)
        assert e.value.params == {"field": "count"}

    def test_unexpected(self) -> None:
        with pytest.raises(core_api.APIError, match="invalid-request") as e:
            core_api_schema.validate({"count": 1, "other": 1}, self.SCHEMA)
        assert e.value.params == {"field": "other"}

    def test_invalid_in_list_item(self) -> None:
        assert_invalid({"count": 1, "items": [{"x": 1}, {"x": "a"}]}, self.SCHEMA, "items")

    def test_missing_in_list_item(self) -> None:
        schema = dict(self.SCHEMA, properties=dict(self.SCHEMA["properties"]))
        schema["properties"]["items"] = {"type": "array", "items": {"type": "object", "required": ["x"]}}
        assert_invalid({"count": 1, "items": [{}]}, schema, "items")

    def test_invalid_without_field(self) -> None:
        with pytest.raises(core_api.APIError, match="invalid-request") as e:
            core_api_schema.validate([], self.SCHEMA)
        assert e.value.params == {}

    @pytest.mark.parametrize("value", [1.0, True, "1"])
    def test_integer_is_strict(self, value) -> None:
        assert_invalid({"count": value}, self.SCHEMA, "count")

    def test_number_refuses_boolean(self) -> None:
        assert_invalid({"count": 1, "level": True}, self.SCHEMA, "level")

    def test_valid(self) -> None:
        core_api_schema.validate({"count": 1, "level": 1.5, "items": [{"x": 2}]}, self.SCHEMA)
