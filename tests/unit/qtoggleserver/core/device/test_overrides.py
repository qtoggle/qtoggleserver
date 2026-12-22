import pytest

from qtoggleserver.conf import settings
from qtoggleserver.core.device import attrs as device_attrs


@pytest.fixture(autouse=True)
def no_cache(mocker):
    mocker.patch.object(device_attrs, "load_dynamic_attrdefs", return_value={})
    for cache in ("_attrdefs_cache", "_to_json_attrdefs_cache", "_attrs_cache", "_disclosed_attrs_cache"):
        mocker.patch.object(device_attrs, cache, None)


async def test_date_not_modifiable(mocker):
    """Should send a definition of `date` when it can't be set, since clients take it as modifiable."""

    mocker.patch.object(settings.system.date, "set_cmd", None)
    assert (await device_attrs.to_json())["definitions"]["date"] == {
        "description": "The current system date and time.",
        "type": "number",
        "modifiable": False,
    }


async def test_date_modifiable(mocker):
    """Should leave the standard definition of `date` implicit when it can be set."""

    mocker.patch.object(settings.system.date, "set_cmd", "true")
    assert "date" not in (await device_attrs.to_json())["definitions"]
    assert (await device_attrs.get_attrdefs())["date"]["modifiable"] is True


def test_complete_definitions():
    """Definitions that are sent, always or only at times, must have all the mandatory fields."""

    sent = {name: attrdef for name, attrdef in device_attrs.ATTRDEFS.items() if attrdef.get("_standard") is not True}
    assert {"date", "temperature"} <= set(sent)
    for name, attrdef in sent.items():
        assert {"type", "description", "modifiable"} <= set(attrdef), name
