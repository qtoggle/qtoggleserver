from qtoggleserver.lib.ble import Agent, BLEPeripheral


def test_retry_count():
    class Device(BLEPeripheral):
        make_port_args = poll = None

    assert Device(address="00:1A:22:AA:BB:CC")._retry_count == 3
    assert Device(address="00:1A:22:AA:BB:CC", retry_count=7)._retry_count == 7


async def test_cleanup_stops_polling(mocker):
    class Device(BLEPeripheral):
        make_port_args = None

        async def poll(self) -> None:
            pass

    agent = Agent(mocker.Mock())
    mocker.patch("qtoggleserver.lib.ble.get_agent", return_value=agent)
    device = Device(name="device", address="00:1A:22:AA:BB:CC", secret="1234")
    await device.handle_init()
    await device.handle_enable()
    poll_task = device._poll_task
    assert agent.secrets_by_address

    await device.handle_cleanup()

    assert poll_task.done()
    assert not agent.secrets_by_address
