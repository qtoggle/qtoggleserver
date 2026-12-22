import copy

from typing import Any, Self


class ReservedParamError(Exception):
    def __init__(self, names: set[str]) -> None:
        super().__init__(f"Reserved names used as params: {', '.join(sorted(names))}")


class DriverParamsMixin:
    """Remember the driver path and the params an instance was created with. Only `create()` records them."""

    # What the root class itself takes, such as a name; everything else is a param of the driver
    INSTANCE_FIELDS: tuple[str, ...] = ()

    _driver: str | None = None
    _params: dict[str, Any] | None = None

    @classmethod
    def split_args(cls, args: dict[str, Any]) -> tuple[dict[str, Any], dict[str, Any]]:
        """Split `args` into instance fields and params. Params are in a `params` dict, or next to the fields, as in the
        config file."""

        fields = {k: v for k, v in args.items() if k in cls.INSTANCE_FIELDS}
        params = {k: v for k, v in args.items() if k not in (*cls.INSTANCE_FIELDS, "id", "driver", "params")}

        return fields, params | args.get("params", {})

    @classmethod
    def create(cls, driver: str, fields: dict[str, Any], params: dict[str, Any]) -> Self:
        reserved = params.keys() & {"id", "driver", *cls.INSTANCE_FIELDS, *fields}
        if reserved:
            raise ReservedParamError(reserved)

        # Set before `__init__`, which may need them. Drivers get their own copy of the params, which they may change.
        instance = cls.__new__(cls)
        instance._driver = driver
        instance._params = copy.deepcopy(params)
        instance.__init__(**fields, **copy.deepcopy(params))

        return instance

    def get_driver(self) -> str:
        return self._driver or f"{self.__class__.__module__}.{self.__class__.__name__}"

    def get_params(self) -> dict[str, Any]:
        return self._params or {}
