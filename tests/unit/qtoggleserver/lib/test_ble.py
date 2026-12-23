from qtoggleserver.lib.ble import BLEPeripheral


def test_retry_count():
    class Device(BLEPeripheral):
        make_port_args = poll = None

    assert Device(address="00:1A:22:AA:BB:CC")._retry_count == 3
    assert Device(address="00:1A:22:AA:BB:CC", retry_count=7)._retry_count == 7
