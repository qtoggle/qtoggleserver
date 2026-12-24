import copy

import pytest

from qtoggleserver.core import api as core_api
from qtoggleserver.core import attrdefs as core_attrdefs
from qtoggleserver.core import ports as core_ports
from qtoggleserver.core.api import schema as core_api_schema
from qtoggleserver.core.device import attrs as device_attrs
from qtoggleserver.slaves.ports import SlavePort


class TestResolve:
    async def test_calls_callable_fields(self):
        """Should call callable fields with the given arguments, awaiting the results that need it."""

        async def max_(arg):
            return arg * 2

        attrdefs = {"a": {"type": "number", "modifiable": lambda arg: arg > 0, "min": lambda arg: arg, "max": max_}}
        resolved = await core_attrdefs.resolve(attrdefs, 5)
        assert resolved == {"a": {"type": "number", "modifiable": True, "min": 5, "max": 10}}

    async def test_leaves_out_disabled(self):
        """Should leave out disabled definitions and drop `_enabled` from the others."""

        attrdefs = {
            "a": {"type": "boolean", "_enabled": lambda: False},
            "b": {"type": "boolean", "_enabled": True},
            "c": {"type": "boolean", "_enabled": False},
        }
        assert await core_attrdefs.resolve(attrdefs) == {"b": {"type": "boolean"}}

    async def test_keeps_input(self):
        """Should not change the given definitions."""

        attrdefs = {"a": {"type": "boolean", "_enabled": lambda: True}}
        await core_attrdefs.resolve(attrdefs)
        assert callable(attrdefs["a"]["_enabled"])


class TestToSchema:
    def test_string(self):
        attrdef = {"type": "string", "min": 1, "max": 9, "pattern": "^a+$", "display_name": "S", "_x": 1}
        assert core_attrdefs.to_schema(attrdef) == {"type": "string", "minLength": 1, "maxLength": 9, "pattern": "^a+$"}

    def test_number(self):
        attrdef = {"type": "number", "min": 0.5, "max": 2, "step": 0.5, "unit": "V"}
        assert core_attrdefs.to_schema(attrdef) == {"type": "number", "minimum": 0.5, "maximum": 2}

    def test_integer(self):
        attrdef = {"type": "number", "integer": True, "min": 0}
        assert core_attrdefs.to_schema(attrdef) == {"type": "integer", "minimum": 0}

    def test_choices(self):
        attrdef = {"type": "string", "choices": [{"value": "a"}, {"value": "b", "display_name": "B"}]}
        assert core_attrdefs.to_schema(attrdef) == {"type": "string", "enum": ["a", "b"]}

    def test_exclude(self):
        """Should reject only the excluded values, also next to null."""

        schema = core_attrdefs.to_schema({"type": "string", "exclude": ["a", "b"], "nullable": True})
        assert schema == {"type": ["string", "null"], "not": {"enum": ["a", "b"]}}
        core_api_schema.validate("c", schema)
        core_api_schema.validate(None, schema)
        with pytest.raises(core_api.APIError):
            core_api_schema.validate("a", schema)

    def test_union(self):
        """Should accept a value that matches any variant, by all the rules of that variant."""

        attrdef = {
            "type": "union",
            "variants": [
                {"type": "number", "integer": True, "min": 0, "max": 9},
                {"type": "string", "pattern": "^0x[0-9a-f]+$"},
                {"type": "list", "items": {"type": "union", "variants": [{"type": "boolean"}, {"type": "number"}]}},
            ],
        }
        schema = core_attrdefs.to_schema(attrdef)
        for value in (5, "0x1f", [], [True, 1.5]):
            core_api_schema.validate(value, schema)
        for value in (10, 1.5, "5", True, None, ["a"], {}):
            with pytest.raises(core_api.APIError):
                core_api_schema.validate(value, schema)
        core_api_schema.validate(None, core_attrdefs.to_schema(attrdef | {"nullable": True}))

    def test_union_error_field(self):
        """Should name the attribute when its value matches no variant."""

        attrdef = {"type": "union", "variants": [{"type": "number"}, {"type": "boolean"}]}
        schema = {"type": "object", "properties": {"skip": core_attrdefs.to_schema(attrdef)}}
        with pytest.raises(core_api.APIError) as exc_info:
            core_api_schema.validate({"skip": "x"}, schema)
        assert exc_info.value.params == {"field": "skip"}

    def test_nullable(self):
        """Should accept null next to the values that match the other rules."""

        attrdef = {"type": "number", "integer": True, "min": 1, "nullable": True}
        assert core_attrdefs.to_schema(attrdef) == {"type": ["integer", "null"], "minimum": 1}

        attrdef = {"type": "string", "choices": [{"value": "a"}], "nullable": True}
        assert core_attrdefs.to_schema(attrdef) == {"type": ["string", "null"], "enum": ["a", None]}
        assert attrdef["choices"] == [{"value": "a"}]

    def test_server_only_rules(self):
        """Should add the rules of the `_schema` field, which clients don't see."""

        attrdef = {"type": "string", "_schema": {"enum": ["a"]}}
        assert core_attrdefs.to_schema(attrdef) == {"type": "string", "enum": ["a"]}
        assert core_attrdefs.to_json(attrdef) == {"type": "string"}

    def test_boolean(self):
        assert core_attrdefs.to_schema({"type": "boolean", "modifiable": True}) == {"type": "boolean"}

    def test_list(self):
        attrdef = {"type": "list", "items": {"type": "string", "max": 8}, "min": 1, "max": 4, "unique": True}
        assert core_attrdefs.to_schema(attrdef) == {
            "type": "array",
            "items": {"type": "string", "maxLength": 8},
            "minItems": 1,
            "maxItems": 4,
            "uniqueItems": True,
        }

    def test_object_with_properties(self):
        attrdef = {
            "type": "object",
            "properties": {
                "value": {"type": "number", "required": True},
                "display_name": {"type": "string", "max": 64},
            },
        }
        assert core_attrdefs.to_schema(attrdef) == {
            "type": "object",
            "properties": {"value": {"type": "number"}, "display_name": {"type": "string", "maxLength": 64}},
            "required": ["value"],
            "additionalProperties": False,
        }

    def test_object_without_required_properties(self):
        attrdef = {"type": "object", "properties": {"a": {"type": "boolean"}}}
        assert "required" not in core_attrdefs.to_schema(attrdef)

    def test_map(self):
        attrdef = {"type": "object", "values": {"type": "number", "integer": True}, "min": 1, "max": 8}
        assert core_attrdefs.to_schema(attrdef) == {
            "type": "object",
            "additionalProperties": {"type": "integer"},
            "propertyNames": {"minLength": 1, "maxLength": 256},
            "minProperties": 1,
            "maxProperties": 8,
        }

    def test_map_keys(self):
        attrdef = {"type": "object", "values": {"type": "boolean"}, "keys": {"type": "string", "max": 4}}
        assert core_attrdefs.to_schema(attrdef)["propertyNames"] == {
            "allOf": [{"minLength": 1, "maxLength": 256}, {"type": "string", "maxLength": 4}]
        }


class TestStandardLists:
    """The standard attributes that hold lists must accept the values that the server gives."""

    @pytest.mark.parametrize(
        ("attrdef", "valid", "invalid"),
        [
            (device_attrs.ATTRDEFS["flags"], [[], ["listen", "tls"]], [["tls", "tls"], [1], "tls"]),
            (SlavePort._PROVISIONING_ATTRDEF, [["tag", "value"]], [["tag", "tag"]]),
            (
                core_ports.STANDARD_ATTRDEFS["choices"],
                [[{"value": 1}, {"value": 2.5, "display_name": "Two"}]],
                [[{"display_name": "One"}], [{"value": "1"}], [1]],
            ),
        ],
        ids=["flags", "provisioning", "choices"],
    )
    def test_values(self, attrdef, valid, invalid):
        schema = core_attrdefs.to_schema(attrdef)
        for value in valid:
            core_api_schema.validate(value, schema)
        for value in invalid:
            with pytest.raises(core_api.APIError):
                core_api_schema.validate(value, schema)


class TestNestedValues:
    """Check values against the schemas of nested definitions."""

    CHOICES = {
        "type": "list",
        "items": {
            "type": "object",
            "properties": {"value": {"type": "number", "required": True}, "display_name": {"type": "string"}},
        },
        "min": 2,
    }
    MAP = {
        "type": "object",
        "values": {"type": "list", "items": {"type": "number"}},
        "keys": {"type": "string", "max": 8},
    }

    @pytest.mark.parametrize(
        "value",
        [
            [{"value": 1}, {"value": 2, "display_name": "Two"}],
            [{"value": 1.5}, {"value": 1.5}],
        ],
    )
    def test_list_of_objects_valid(self, value):
        core_api_schema.validate(value, core_attrdefs.to_schema(self.CHOICES))

    @pytest.mark.parametrize(
        "value",
        [
            [{"value": 1}],  # too short
            [{"value": 1}, {"display_name": "Two"}],  # missing required property
            [{"value": 1}, {"value": 2, "other": 3}],  # unknown property
            [{"value": 1}, {"value": "2"}],  # wrong type
            {"value": 1},  # not a list
        ],
    )
    def test_list_of_objects_invalid(self, value):
        with pytest.raises(core_api.APIError):
            core_api_schema.validate(value, core_attrdefs.to_schema(self.CHOICES))

    @pytest.mark.parametrize("value", [{}, {"a": [1, 2]}, {"port_1.x": []}, {"1": [1]}, {"0x* lamp": []}])
    def test_map_valid(self, value):
        core_api_schema.validate(value, core_attrdefs.to_schema(self.MAP))

    @pytest.mark.parametrize(
        "value",
        [
            {"a": [1, "b"]},  # wrong value
            {"": [1]},  # empty key
            {"toolong123": [1]},  # key against `keys`
            {"a": 1},  # value not a list
        ],
    )
    def test_map_invalid(self, value):
        with pytest.raises(core_api.APIError):
            core_api_schema.validate(value, core_attrdefs.to_schema(self.MAP))


class TestToJSON:
    def test_leaves_out_server_fields(self):
        """Should leave out fields starting with `_` and boolean fields that are false."""

        attrdef = {
            "type": "number",
            "modifiable": False,
            "integer": False,
            "reconnect": False,
            "_persisted": True,
            "_getter": lambda: 1,
        }
        assert core_attrdefs.to_json(attrdef) == {"type": "number", "modifiable": False}

    @pytest.mark.parametrize(
        "wrap",
        [
            lambda d: {"type": "list", "items": d},
            lambda d: {"type": "object", "keys": d, "values": d},
            lambda d: {"type": "object", "properties": {"_name": d}},
            lambda d: {"type": "union", "variants": [d, {"type": "list", "items": d}]},
        ],
    )
    def test_nested(self, wrap):
        """Should drop the fields of inner definitions too, but no property."""

        inner = {"type": "number", "integer": False, "_schema": {"multipleOf": 2}, "min": 0}
        assert core_attrdefs.to_json(wrap(inner)) == wrap({"type": "number", "min": 0})

    def test_copies(self):
        """Should return a copy that shares nothing with the given definition."""

        attrdef = {"type": "string", "choices": [{"value": "a"}]}
        result = core_attrdefs.to_json(attrdef)
        result["choices"].append({"value": "b"})
        assert attrdef["choices"] == [{"value": "a"}]


class TestSensitive:
    ATTRDEFS = {
        "key": {"type": "string", "sensitive": True},
        "pin": {"type": "number", "sensitive": True},
        "name": {"type": "string"},
        "auth": {
            "type": "object",
            "properties": {"user": {"type": "string"}, "password": {"type": "string", "sensitive": True}},
        },
        "tokens": {"type": "object", "values": {"type": "string", "sensitive": True}},
        "codes": {"type": "list", "items": {"type": "string", "sensitive": True}},
    }

    def test_hide(self):
        """Should tell only whether sensitive strings are set, at any depth, and leave the input alone."""

        attrs = {
            "key": "k",
            "pin": 5,
            "name": "n",
            "auth": {"user": "u", "password": "p"},
            "tokens": {"a": "x", "b": ""},
            "codes": ["1", ""],
            "unknown": "v",
        }
        assert core_attrdefs.hide_sensitive(self.ATTRDEFS, attrs) == {
            "key": "set",
            "pin": None,
            "name": "n",
            "auth": {"user": "u", "password": "set"},
            "tokens": {"a": "set", "b": ""},
            "codes": ["set", ""],
            "unknown": "v",
        }
        assert attrs["auth"]["password"] == "p"
        assert core_attrdefs.hide_sensitive(self.ATTRDEFS, {"key": "", "auth": None}) == {"key": "", "auth": None}

    def test_hide_union(self):
        """Should hide a sensitive union, and sensitive values inside the variants."""

        variants = [
            {"type": "string", "sensitive": True},
            {"type": "boolean"},
            {"type": "object", "properties": {"token": {"type": "string", "sensitive": True}}},
        ]
        attrdefs = {"auth": {"type": "union", "variants": variants}}
        assert core_attrdefs.hide_sensitive(attrdefs, {"auth": "secret"}) == {"auth": "set"}
        assert core_attrdefs.hide_sensitive(attrdefs, {"auth": True}) == {"auth": True}
        assert core_attrdefs.hide_sensitive(attrdefs, {"auth": {"token": "secret"}}) == {"auth": {"token": "set"}}
        attrdefs = {"auth": {"type": "union", "variants": [{"type": "string"}, {"type": "number"}], "sensitive": True}}
        assert core_attrdefs.hide_sensitive(attrdefs, {"auth": "secret"}) == {"auth": "set"}
        assert core_attrdefs.hide_sensitive(attrdefs, {"auth": 5}) == {"auth": None}

    def test_hide_unknown_variant(self):
        """Should cope with a variant of an unknown type, which a newer slave may send."""

        variants = [{"type": "other"}, {}, {"type": "string", "sensitive": True}]
        attrdefs = {"auth": {"type": "union", "variants": variants}}
        assert core_attrdefs.hide_sensitive(attrdefs, {"auth": "secret"}) == {"auth": "set"}

    def test_drop_hidden(self):
        """Should leave out only the sensitive values that were hidden."""

        attrs = {"key": "set", "pin": None, "name": "set", "unknown": "set"}
        assert core_attrdefs.drop_hidden(self.ATTRDEFS, attrs) == {"name": "set", "unknown": "set"}
        attrs = {"key": "", "pin": 5}
        assert core_attrdefs.drop_hidden(self.ATTRDEFS, attrs) == attrs
        assert core_attrdefs.drop_hidden(self.ATTRDEFS, {"key": "k"}) == {"key": "k"}

    @pytest.mark.parametrize(
        ("name", "value"),
        [
            ("auth", {"user": "u", "password": "p"}),
            ("tokens", {"a": "", "b": "t"}),
            ("codes", ["", "c"]),
            ("choice", "s"),
            ("choice", {"token": "t"}),
        ],
    )
    def test_drop_hidden_nested(self, name, value):
        """Should leave out an attribute that holds a hidden value inside, but keep one with the actual value."""

        variants = [
            {"type": "string", "sensitive": True},
            {"type": "object", "properties": {"token": {"type": "string", "sensitive": True}}},
        ]
        attrdefs = self.ATTRDEFS | {"choice": {"type": "union", "variants": variants}}
        backup = core_attrdefs.hide_sensitive(attrdefs, {name: value, "name": "n"})
        assert core_attrdefs.drop_hidden(attrdefs, backup) == {"name": "n"}
        assert core_attrdefs.drop_hidden(attrdefs, {name: value}) == {name: value}

    @pytest.mark.parametrize(
        ("name", "value"),
        [
            ("key", "k"),
            ("key", ""),
            ("key", None),
            ("pin", 5),
            ("name", "set"),
            ("auth", {"user": "u", "password": "p"}),
            ("choice", "s"),
            ("choice", {"token": "t"}),
            ("unknown", "v"),
        ],
    )
    def test_restore_hidden(self, name, value):
        """Should undo what hiding did, at any depth."""

        variants = [
            {"type": "string", "sensitive": True},
            {"type": "object", "properties": {"token": {"type": "string", "sensitive": True}}},
        ]
        attrdefs = self.ATTRDEFS | {"choice": {"type": "union", "variants": variants}}
        hidden = core_attrdefs.hide_sensitive(attrdefs, {name: value})
        assert core_attrdefs.restore_hidden(attrdefs, hidden, {name: value}) == {name: value}

    @pytest.mark.parametrize(
        "attrs",
        [
            {},
            {"key": "new", "pin": 6},
            {"key": "", "name": "set"},
            {"auth": {"user": "u"}},
            {"auth": {"password": "new"}},
            {"auth": None},
        ],
    )
    def test_restore_hidden_changed(self, attrs):
        """Should keep what was changed, and not bring back what was left out."""

        stored = {"key": "k", "pin": 5, "name": "n", "auth": {"user": "u", "password": "p"}}
        assert core_attrdefs.restore_hidden(self.ATTRDEFS, attrs, stored) == attrs

    @pytest.mark.parametrize("stored", [{}, {"key": "", "auth": {"password": ""}}, {"auth": None}])
    def test_restore_hidden_not_stored(self, stored):
        """Should leave out what can't be restored, or "set" would become the actual value."""

        hidden = {"key": "set", "name": "set", "auth": {"user": "u", "password": "set"}}
        assert core_attrdefs.restore_hidden(self.ATTRDEFS, hidden, stored) == {"name": "set", "auth": {"user": "u"}}

    def test_drop_hidden_nested_empty(self):
        """Should keep an attribute whose sensitive values inside are missing or empty."""

        for auth in ({"user": "u"}, {"user": "set", "password": ""}, None):
            assert core_attrdefs.drop_hidden(self.ATTRDEFS, {"auth": auth}) == {"auth": auth}


class TestFillDefaults:
    REQUEST = {
        "type": "object",
        "properties": {"url": {"type": "string"}, "method": {"type": "string", "default": "GET"}},
    }

    @pytest.mark.parametrize(
        "attrdef, value, result",
        [
            (REQUEST, {"url": "u"}, {"url": "u", "method": "GET"}),
            (REQUEST, {"method": "PUT"}, {"method": "PUT"}),
            (REQUEST, {"method": None, "x": 1}, {"method": None, "x": 1}),
            (REQUEST | {"nullable": True}, None, None),
            ({"type": "list", "items": REQUEST}, [{}, {"method": "PUT"}], [{"method": "GET"}, {"method": "PUT"}]),
            ({"type": "object", "values": REQUEST}, {"a": {}}, {"a": {"method": "GET"}}),
            ({"type": "union", "variants": [{"type": "string"}, REQUEST]}, {}, {"method": "GET"}),
            ({"type": "union", "variants": [{"type": "string"}, REQUEST]}, "u", "u"),
            (
                {"type": "object", "properties": {"read": REQUEST | {"default": {"url": "d"}}}},
                {},
                {"read": {"url": "d", "method": "GET"}},
            ),
            ({"type": "string", "default": "x"}, "", ""),
            ({}, {"a": 1}, {"a": 1}),
        ],
    )
    def test_ok(self, attrdef, value, result):
        before = copy.deepcopy(value)
        assert core_attrdefs.fill_defaults(attrdef, value) == result
        assert value == before
