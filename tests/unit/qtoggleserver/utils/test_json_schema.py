import pytest

from qtoggleserver.utils.json_schema import find_error


SCHEMA = {
    "type": "object",
    "properties": {
        "host": {"type": "string"},
        "port": {"type": "integer"},
        "my-list": {"type": "array", "items": {"type": "object", "properties": {"a": {}}, "required": ["a"]}},
    },
    "additionalProperties": False,
    "required": ["host", "port"],
}


@pytest.mark.parametrize(
    "value, error",
    [
        ({"host": "h", "port": 1}, None),
        ({"host": 1, "port": 1}, ("invalid", "host")),
        ({"host": "h", "port": 1.0}, ("invalid", "port")),
        ({"host": "h", "port": True}, ("invalid", "port")),
        ({"host": "h"}, ("missing", "port")),
        ({"host": "h", "port": 1, "other-name": 1}, ("unexpected", "other-name")),
        ({"host": "h", "port": 1, "my-list": [{"a": 1}, {}]}, ("invalid", "my-list")),
        ("text", ("invalid", None)),
    ],
)
def test_find_error(value, error):
    assert find_error(value, SCHEMA) == error


def test_find_error_in_list():
    """A list of objects, as `PUT` calls take, names the field inside the object."""
    schema = {"type": "array", "items": SCHEMA}
    assert find_error([{"host": 1, "port": 1}], schema) == ("invalid", "host")
    assert find_error([{"host": "h"}], schema) == ("invalid", None)
