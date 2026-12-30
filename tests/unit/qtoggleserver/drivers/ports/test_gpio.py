import pytest

from qtoggleserver import peripherals
from qtoggleserver.core import ports as core_ports
from qtoggleserver.core.drivers import InvalidParamError
from qtoggleserver.drivers.ports.gpio.gpio import GPIOPort
from qtoggleserver.lib import gpio


DRIVER = "qtoggleserver.drivers.ports.gpio.GPIO"


@pytest.fixture
def pins(tmp_path, mocker):
    """Stands for `/sys/class/gpio`, with GPIOs that are inputs."""

    mocker.patch.object(GPIOPort, "BASE_PATH", str(tmp_path))
    mocker.patch.dict(gpio._applied_settings, clear=True)
    for no in (17, 22):
        (tmp_path / f"gpio{no}").mkdir()
        (tmp_path / f"gpio{no}" / "direction").write_text("in")
        (tmp_path / f"gpio{no}" / "value").write_text("0")

    return tmp_path


@pytest.fixture
async def add(mock_persist_driver, pins):
    async def func(ports):
        p = await peripherals.add({"driver": DRIVER, "params": {"ports": ports}})
        await p.init_ports()
        for id_ in ports:
            await core_ports.get(id_).enable()
        return p

    yield func

    for p in list(peripherals.get_all()):
        await p.cleanup_ports(persisted_data=False)
        await peripherals.remove(p.get_id())


def direction(pins, no):
    return (pins / f"gpio{no}" / "direction").read_text()


class TestConfigure:
    async def test_output(self, pins, add):
        await add({"pump": {"no": 17, "output": True}})

        assert direction(pins, 17) == "out"
        assert await core_ports.get("pump").is_writable()

    @pytest.mark.parametrize("value, text", [(True, "high"), (False, "low")])
    async def test_initial_value(self, pins, add, value, text):
        await add({"pump": {"no": 17, "output": True, "initial_value": value}})

        assert direction(pins, 17) == text

    @pytest.mark.parametrize("text", ["in", "out"])
    async def test_keeps_direction_by_default(self, pins, add, text):
        (pins / "gpio17" / "direction").write_text(text)
        await add({"pump": {"no": 17}})

        assert direction(pins, 17) == text
        assert await core_ports.get("pump").is_writable() == (text == "out")

    async def test_goes_online(self, add):
        p = await add({"pump": {"no": 17}})

        assert p.is_online()
        assert await core_ports.get("pump").get_attr("online")

    async def test_same_number_twice(self, add):
        with pytest.raises(InvalidParamError):
            await add({"pump": {"no": 17}, "lamp": {"no": 17}})


class TestReplacedPorts:
    PORTS = {
        "pump": {"no": 17, "output": True, "initial_value": False},
        "lamp": {"no": 22, "output": True, "initial_value": False},
    }

    async def change(self, pins, p, ports):
        for no in (17, 22):
            (pins / f"gpio{no}" / "direction").write_text("-")
        await peripherals.rebuild(p, p.to_persisted() | {"id": p.get_id(), "params": {"ports": ports}})
        for port in core_ports.get_all():
            await port.enable()

    async def test_only_changed_port_is_set_up(self, pins, add):
        p = await add(self.PORTS)
        await self.change(pins, p, self.PORTS | {"lamp": {"no": 22, "output": True, "initial_value": True}})

        assert direction(pins, 17) == "-"
        assert direction(pins, 22) == "high"

    async def test_new_id_is_not_a_change(self, pins, add):
        p = await add(self.PORTS)
        await self.change(pins, p, {"motor": self.PORTS["pump"], "lamp": self.PORTS["lamp"]})

        assert direction(pins, 17) == "-"

    async def test_removed_and_added_again_sets_up(self, pins, add):
        p = await add(self.PORTS)
        await p.cleanup_ports(persisted_data=True)
        await peripherals.remove(p.get_id())
        (pins / "gpio17" / "direction").write_text("out")
        await add(self.PORTS)

        assert direction(pins, 17) == "low"

    async def test_enabling_again_sets_up(self, pins, add):
        await add(self.PORTS)
        (pins / "gpio17" / "direction").write_text("out")
        port = core_ports.get("pump")
        await port.disable()
        await port.enable()

        assert direction(pins, 17) == "low"


class TestImport:
    async def convert(self, entry, attrs=None, driver=DRIVER):
        if attrs:
            await peripherals.persist.replace("ports", f"gpio{entry['no']}", {"id": f"gpio{entry['no']}"} | attrs)
        params = await peripherals.manager.load_driver(driver).convert_config_ports([entry])

        return params["ports"][f"gpio{entry['no']}"]

    @pytest.mark.parametrize(
        "def_output, attrs, output",
        [
            (None, None, None),
            (True, None, True),
            (True, {"enabled": True, "output": False}, False),
            (False, {"enabled": True, "output": True}, True),
            (None, {"enabled": True, "output": True}, True),
            # What disabled ports saved doesn't count
            (True, {"enabled": False, "output": False}, True),
            (False, {"enabled": False, "output": True}, False),
            (None, {"enabled": False, "output": True}, None),
        ],
    )
    async def test_direction(self, mock_persist_driver, def_output, attrs, output):
        entry = {"driver": DRIVER, "no": 17} | ({} if def_output is None else {"def_output": def_output})

        assert (await self.convert(entry, attrs)).get("output") is output

    async def test_initial_value(self, mock_persist_driver):
        assert await self.convert({"no": 17, "def_value": True}) == {"no": 17, "initial_value": True}

    @pytest.mark.parametrize(
        "def_value, attrs, pull",
        [
            (None, None, "off"),
            (True, None, "up"),
            (False, None, "down"),
            (True, {"enabled": True, "pull": "down"}, "down"),
        ],
    )
    async def test_pull(self, mocker, mock_persist_driver, def_value, attrs, pull):
        driver_class = peripherals.manager.load_driver(DRIVER)
        mocker.patch.object(driver_class, "PORT_PROPERTIES", driver_class.PORT_PROPERTIES | {"pull": gpio.PULL_ATTRDEF})

        assert (await self.convert({"no": 17, "def_value": def_value}, attrs))["pull"] == pull

    async def test_dummies_have_no_number(self, mock_persist_driver):
        driver_class = peripherals.manager.load_driver("qtoggleserver.drivers.ports.dummynumeric.DummyNumeric")
        params = await driver_class.convert_config_ports([{"no": 3, "def_value": 2.5, "def_output": True}])

        assert params == {"ports": {"numeric3": {"output": True, "initial_value": 2.5}}}
        driver_class.check_params(params)


@pytest.mark.parametrize(
    "driver, value, new_value",
    [
        ("qtoggleserver.drivers.ports.gpio.DummyGPIO", True, False),
        ("qtoggleserver.drivers.ports.dummynumeric.DummyNumeric", 2.5, 4),
    ],
)
async def test_dummies(mock_persist_driver, driver, value, new_value):
    ports = {"out": {"output": True, "initial_value": value}, "in": {}}
    p = await peripherals.add({"driver": driver, "params": {"ports": ports}})
    await p.init_ports()
    try:
        port = core_ports.get("out")
        assert await port.is_writable() and not await core_ports.get("in").is_writable()
        assert await port.read_value() == value
        await port.write_value(new_value)
        assert await port.read_value() == new_value
    finally:
        await p.cleanup_ports(persisted_data=False)
        await peripherals.remove(p.get_id())
