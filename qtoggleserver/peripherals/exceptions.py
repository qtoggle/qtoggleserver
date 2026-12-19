class PeripheralException(Exception):
    pass


class DriverLoadError(PeripheralException):
    pass


class DuplicatePeripheral(PeripheralException):
    pass


class InvalidPeripheralName(PeripheralException):
    pass


class NotOurPort(PeripheralException):
    pass
