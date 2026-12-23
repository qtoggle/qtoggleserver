class PeripheralException(Exception):
    pass


class InvalidPeripheralName(PeripheralException):
    pass


class NotOurPort(PeripheralException):
    pass
