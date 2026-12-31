from qtoggleserver import persist
from qtoggleserver.core import port_prefixes
from qtoggleserver.core import ports as core_ports
from qtoggleserver.core import vports as core_vports


class TestVirtualPortPersistence:
    async def test_to_persisted_includes_virtual_value(self):
        """to_persisted should include virtual_value."""
        from tests.unit.qtoggleserver.mock.ports import MockVirtualPort

        vport = MockVirtualPort("vport1")
        vport._virtual_value = 42

        result = await vport.to_persisted()

        assert result["virtual_value"] == 42

    async def test_to_persisted_none_virtual_value(self):
        """to_persisted should include virtual_value even if None."""
        from tests.unit.qtoggleserver.mock.ports import MockVirtualPort

        vport = MockVirtualPort("vport2")
        vport._virtual_value = None

        result = await vport.to_persisted()

        assert result["virtual_value"] is None

    async def test_from_persisted_restores_virtual_value(self):
        """from_persisted should restore virtual_value."""
        from tests.unit.qtoggleserver.mock.ports import MockVirtualPort

        vport = MockVirtualPort("vport3")
        data = {
            "virtual_value": 99,
            "last_read_value": 12,
            "last_read_timestamp": 1001,
        }

        await vport.from_persisted(data)

        assert vport._virtual_value == 99
        assert vport._last_read_value == (12, 1001)

    async def test_from_persisted_handles_missing_virtual_value(self):
        """from_persisted should handle missing virtual_value."""
        from tests.unit.qtoggleserver.mock.ports import MockVirtualPort

        vport = MockVirtualPort("vport4")
        data = {"last_read_value": 12, "last_read_timestamp": 1001}

        await vport.from_persisted(data)

        assert vport._virtual_value is None
        assert vport._last_read_value == (12, 1001)


class TestVirtualPortWriteRetries:
    async def test_no_retry_attrs(self):
        """Writing a virtual port can't fail, so it should not expose the retry attributes."""
        from tests.unit.qtoggleserver.mock.ports import MockVirtualPort

        vport = MockVirtualPort("vport1")

        attrs = await vport.get_attrs()
        assert "write_retry_count" not in attrs
        assert "write_retry_interval" not in attrs

    async def test_no_enforce_value_attr(self):
        """A virtual port's value only changes by writes, so it should not expose `enforce_value`."""
        from tests.unit.qtoggleserver.mock.ports import MockVirtualPort

        vport = MockVirtualPort("vport1")

        assert "enforce_value" not in await vport.get_attrs()


async def test_init_goes_on_after_a_bad_one(mock_persist_driver, caplog):
    port_prefixes.reserve("hub", "slave hub")
    for id_ in ("hub.x", "vport1"):
        await persist.replace("vports", id_, {"type": "boolean"})
    try:
        await core_vports.init()

        assert core_ports.get("hub.x") is None
        assert core_ports.get("vport1")
        assert "failed to load virtual port hub.x" in caplog.text
    finally:
        core_vports._vport_args.clear()
        for port in list(core_ports.get_all()):
            await port.remove(persisted_data=False)
