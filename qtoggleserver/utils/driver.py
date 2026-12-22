import copy
import secrets

from typing import Any, Self


class ReservedParamError(Exception):
    def __init__(self, names: set[str]) -> None:
        super().__init__(f"Reserved names used as params: {', '.join(sorted(names))}")


class DriverMixin:
    """What all configurable drivers share: a name, an id, and the driver path and params they were created with."""

    # Starts the ids of instances without a name
    ID_PREFIX = "driver"

    # What the base class itself takes, such as a name; everything else is a param of the driver
    BASE_FIELDS: tuple[str, ...] = ()

    # Set by `create()`, before `__init__`
    _id: str | None = None
    _driver: str | None = None
    _params: dict[str, Any] | None = None

    def __init__(self, name: str | None = None) -> None:
        self._name: str | None = name
        self._id = name or self._id or f"{self.ID_PREFIX}_{secrets.token_hex(4)}"

    @classmethod
    def split_args(cls, args: dict[str, Any]) -> tuple[dict[str, Any], dict[str, Any]]:
        """Split `args` into base fields and params. Params may be in `params`, next to the fields, or both."""

        fields = {k: v for k, v in args.items() if k in cls.BASE_FIELDS}
        params = {k: v for k, v in args.items() if k not in (*cls.BASE_FIELDS, "id", "driver", "params")}

        return fields, params | args.get("params", {})

    @classmethod
    def create(cls, driver: str, fields: dict[str, Any], params: dict[str, Any], id_: str | None = None) -> Self:
        """Create an instance that knows its driver path and params. Without a name, it gets `id_` or a random id."""

        reserved = params.keys() & {"id", "driver", *cls.BASE_FIELDS, *fields}
        if reserved:
            raise ReservedParamError(reserved)

        # Drivers get their own copy of the params, which they may change
        instance = cls.__new__(cls)
        instance._id = id_
        instance._driver = driver
        instance._params = copy.deepcopy(params)
        instance.__init__(**fields, **copy.deepcopy(params))

        return instance

    def get_id(self) -> str:
        return self._id

    def get_name(self) -> str | None:
        return self._name

    def get_driver(self) -> str:
        return self._driver or f"{self.__class__.__module__}.{self.__class__.__name__}"

    def get_params(self) -> dict[str, Any]:
        return self._params or {}
