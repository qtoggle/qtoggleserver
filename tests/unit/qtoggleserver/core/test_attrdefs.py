from qtoggleserver.core import attrdefs as core_attrdefs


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

    def test_boolean(self):
        assert core_attrdefs.to_schema({"type": "boolean", "modifiable": True}) == {"type": "boolean"}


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

    def test_copies(self):
        """Should return a copy that shares nothing with the given definition."""

        attrdef = {"type": "string", "choices": [{"value": "a"}]}
        result = core_attrdefs.to_json(attrdef)
        result["choices"].append({"value": "b"})
        assert attrdef["choices"] == [{"value": "a"}]
