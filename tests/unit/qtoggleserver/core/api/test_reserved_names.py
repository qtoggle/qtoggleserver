import pytest

from qtoggleserver.core import api as core_api
from qtoggleserver.core import attrdefs as core_attrdefs
from qtoggleserver.core.api import schema as core_api_schema
from qtoggleserver.core.api.funcs import device as device_api_funcs
from qtoggleserver.core.api.funcs import ports as ports_api_funcs
from qtoggleserver.core.device import attrs as device_attrs


@pytest.mark.parametrize("name", ["value", "add", "last_value", "__proto__"])
async def test_device_name(name, mock_api_request_maker, mocker):
    """Should reject a reserved device name."""

    spy_set_attrs = mocker.patch.object(device_attrs, "set_attrs")
    request = mock_api_request_maker("PATCH", "/device", access_level=core_api.ACCESS_LEVEL_ADMIN)
    with pytest.raises(core_api.APIError) as exc_info:
        await device_api_funcs.patch_device(request, {"name": name})
    assert (exc_info.value.status, exc_info.value.code) == (400, "invalid-field")
    assert exc_info.value.params == {"field": "name"}
    spy_set_attrs.assert_not_called()


@pytest.mark.parametrize("port_id", ["value", "add", "last_value", "__proto__"])
async def test_port_id(port_id, mock_api_request_maker, mocker):
    """Should reject a reserved id for a new virtual port."""

    spy_add = mocker.patch.object(ports_api_funcs, "add_virtual_port")
    request = mock_api_request_maker("POST", "/ports", access_level=core_api.ACCESS_LEVEL_ADMIN)
    with pytest.raises(core_api.APIError) as exc_info:
        await ports_api_funcs.post_ports(request, {"id": port_id, "type": "boolean"})
    assert (exc_info.value.status, exc_info.value.code) == (400, "invalid-field")
    assert exc_info.value.params == {"field": "id"}
    spy_add.assert_not_called()


def test_similar_names():
    """Should accept names that only contain reserved ones."""

    name_schema = core_attrdefs.to_schema(device_attrs.ATTRDEFS["name"])
    for name in ("values", "Value", "my_value"):
        core_api_schema.validate(name, name_schema)
    for port_id in ("values", "lamp.value", "add-1"):
        core_api_schema.validate({"id": port_id, "type": "boolean"}, core_api_schema.POST_PORTS)
