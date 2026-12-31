import pytest

from qtoggleserver.core import port_prefixes
from qtoggleserver.core import ports as core_ports
from tests.unit.qtoggleserver.mock.ports import MockNumberPort


SLAVE = "slave hub"  # any object may be an owner


class OwnedPort(MockNumberPort):
    def get_prefix_owner(self) -> object:
        return SLAVE


@pytest.fixture
async def load(mock_persist_driver):
    ports = []

    async def func(id_, driver=MockNumberPort):
        ports.extend(await core_ports.load([{"driver": driver, "port_id": id_, "value": None}]))

    yield func

    for port in ports:
        await port.remove(persisted_data=False)


class TestReserve:
    @pytest.mark.parametrize("other", ["hub", "hub.extra", "hub.a.b"])
    @pytest.mark.parametrize("owners", [(SLAVE, "other"), (SLAVE, None), (None, SLAVE)])
    def test_overlap(self, other, owners):
        port_prefixes.reserve("hub", owners[0])
        with pytest.raises(port_prefixes.PrefixInUse):
            port_prefixes.reserve(other, owners[1])

    def test_overlap_with_longer_one(self):
        port_prefixes.reserve("hub.extra")
        with pytest.raises(port_prefixes.PrefixInUse):
            port_prefixes.reserve("hub", SLAVE)

    @pytest.mark.parametrize("prefix, reserved", [("hub", "hub.extra"), ("hub.extra.more", "hub.extra")])
    def test_error_tells_existing_reservation(self, prefix, reserved):
        port_prefixes.reserve("hub.extra", "other")
        with pytest.raises(port_prefixes.PrefixInUse) as e:
            port_prefixes.reserve(prefix, SLAVE)

        assert (e.value.prefix, e.value.owner) == (reserved, "other")

    def test_ownerless_ones_may_overlap(self):
        port_prefixes.reserve("hub")
        port_prefixes.reserve("hub.extra")

    def test_same_owner(self):
        port_prefixes.reserve("hub", SLAVE)
        port_prefixes.reserve("hub", SLAVE)

    @pytest.mark.parametrize("other", ["hubx", "hu", "x.hub"])
    def test_no_overlap(self, other):
        port_prefixes.reserve("hub", SLAVE)
        port_prefixes.reserve(other, "other")

    async def test_used_by_local_port(self, load):
        await load("hub.x")
        port_prefixes.reserve("hub")
        port_prefixes.release("hub")
        with pytest.raises(port_prefixes.PrefixInUse):
            port_prefixes.reserve("hub", SLAVE)

    @pytest.mark.parametrize("id_, driver", [("hub", MockNumberPort), ("hubx.y", MockNumberPort), ("hub.x", OwnedPort)])
    async def test_not_used_by_local_port(self, load, id_, driver):
        await load(id_, driver)
        port_prefixes.reserve("hub", SLAVE)


class TestRelease:
    def test_release(self):
        port_prefixes.reserve("hub", SLAVE)
        port_prefixes.release("hub", SLAVE)
        port_prefixes.reserve("hub", "other")

    @pytest.mark.parametrize("owner", [None, "other"])
    def test_only_by_its_owner(self, owner):
        port_prefixes.reserve("hub", SLAVE)
        port_prefixes.release("hub", owner)

        assert port_prefixes.get_owner("hub.x") == SLAVE

    def test_missing(self):
        port_prefixes.release("hub")
        port_prefixes.release("hub", SLAVE)


class TestGetOwner:
    @pytest.mark.parametrize(
        "id_, owner",
        [("hub.x", SLAVE), ("hub.x.y", SLAVE), ("hub", None), ("hubx.y", None), ("other.x", None), ("free.x", None)],
    )
    def test_get_owner(self, id_, owner):
        port_prefixes.reserve("hub", SLAVE)
        port_prefixes.reserve("free")

        assert port_prefixes.get_owner(id_) == owner

    def test_dotted_prefix(self):
        port_prefixes.reserve("a.b", SLAVE)

        assert port_prefixes.get_owner("a.b.c") == SLAVE
        assert port_prefixes.get_owner("a.x") is None


class TestLoadPort:
    async def test_reserved(self, load):
        port_prefixes.reserve("hub", SLAVE)
        with pytest.raises(core_ports.PortLoadErrors) as e:
            await load("hub.x")

        assert isinstance(e.value.errors[0], core_ports.ReservedPort)
        assert str(e.value.errors[0]) == "Port id hub.x is reserved for slave hub"
        assert e.value.errors[0].prefix == "hub"
        assert core_ports.get("hub.x") is None

    async def test_owner(self, load):
        port_prefixes.reserve("hub", SLAVE)
        await load("hub.x", OwnedPort)

        assert core_ports.get("hub.x")

    async def test_ownerless(self, load):
        port_prefixes.reserve("inverter")
        await load("inverter.battery_power")

        assert core_ports.get("inverter.battery_power")


class TestGetPrefix:
    def test_longest(self):
        port_prefixes.reserve("a")
        port_prefixes.reserve("a.b")

        assert port_prefixes.get_prefix("a.b.x") == "a.b"
        assert port_prefixes.get_prefix("a.bc.x") == "a"
        assert port_prefixes.get_prefix("a") is None
