import asyncio
import copy
import logging
import secrets

from collections.abc import ValuesView
from typing import Any, Self

from qtoggleserver import persist
from qtoggleserver.utils import dynload as dynload_utils


logger = logging.getLogger(__name__)


class DriverLoadError(Exception):
    pass


class DuplicateDriverID(Exception):
    pass


class ReservedParamError(Exception):
    def __init__(self, names: set[str]) -> None:
        super().__init__(f"Reserved names used as params: {', '.join(sorted(names))}")


class DriverMixin:
    """What all configurable drivers share: an id, and the driver path and params they were created with."""

    # Starts the random ids
    ID_PREFIX = "driver"

    # What the base class itself takes, such as a name; everything else is a param of the driver
    BASE_FIELDS: tuple[str, ...] = ()

    # Set by `create()`, before `__init__`
    _id: str | None = None
    _driver: str | None = None
    _params: dict[str, Any] | None = None

    def __init__(self) -> None:
        self._id = self._id or f"{self.ID_PREFIX}_{secrets.token_hex(4)}"

    @classmethod
    def split_args(cls, args: dict[str, Any]) -> tuple[dict[str, Any], dict[str, Any]]:
        """Split `args` into base fields and params. Params may be in `params`, next to the fields, or both."""

        fields = {k: v for k, v in args.items() if k in cls.BASE_FIELDS}
        params = {k: v for k, v in args.items() if k not in (*cls.BASE_FIELDS, "id", "driver", "params")}

        return fields, params | args.get("params", {})

    @classmethod
    def create(cls, driver: str, fields: dict[str, Any], params: dict[str, Any], id_: str | None = None) -> Self:
        """Create an instance that knows its driver path and params. Without an `id_`, it gets a random one."""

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

    def get_driver(self) -> str:
        return self._driver or f"{self.__class__.__module__}.{self.__class__.__name__}"

    def get_params(self) -> dict[str, Any]:
        return self._params or {}

    def to_persisted(self) -> dict[str, Any]:
        return {"driver": self.get_driver(), "params": self.get_params()}


class DriverManager[T: DriverMixin]:
    """Creates, saves and loads the instances of one kind of driver, such as peripherals."""

    def __init__(self, persist_collection: str) -> None:
        self._persist_collection: str = persist_collection
        self._instances: dict[str, T] = {}

    def get_all(self) -> ValuesView[T]:
        return self._instances.values()

    def get(self, id_: str) -> T | None:
        return self._instances.get(id_)

    async def add(self, args: dict[str, Any], persisted_data: bool = True, **extra_fields) -> T:
        """Create an instance from `args`, which hold its driver, base fields and params, and its id if it had one.
        The driver also gets the `extra_fields`, which aren't saved."""

        logger.debug('creating instance of driver "%s"', args["driver"])
        instance = self.create_instance(self.load_driver(args["driver"]), args, **extra_fields)
        id_ = instance.get_id()
        if id_ in self._instances:
            raise DuplicateDriverID(f"{instance} already exists")

        await self.init_instance(instance)
        self._instances[id_] = instance

        if persisted_data:
            await self.update(instance)

        return instance

    async def remove(self, id_: str, persisted_data: bool = True) -> None:
        instance = self._instances[id_]

        await self.cleanup_instance(instance)
        self._instances.pop(id_)
        logger.debug("%s removed", instance)

        if persisted_data:
            await persist.remove(self._persist_collection, filt={"id": id_})

    async def update(self, instance: T) -> None:
        """Save an instance that has changed."""

        await persist.replace(self._persist_collection, instance.get_id(), instance.to_persisted())

    async def replace(self, id_: str, args: dict[str, Any]) -> T:
        """Replace an instance with one made from `args`, whose id may differ. If that fails, put the old one back."""

        old_args = self._instances[id_].to_persisted() | {"id": id_}
        await self.remove(id_, persisted_data=False)

        try:
            instance = await self.add(args)
        except Exception:
            logger.warning('putting "%s" back after failing to replace it', id_)
            try:
                await self.add(old_args)
            except Exception:
                logger.critical('failed to put "%s" back', id_, exc_info=True)
            raise

        if instance.get_id() != id_:
            await persist.remove(self._persist_collection, filt={"id": id_})

        return instance

    async def load(self) -> None:
        for args in await persist.query(self._persist_collection):
            await self.try_add(args, persisted_data=False)

    async def try_add(self, args: dict[str, Any], **options) -> None:
        """Add an instance at startup, where a bad one must not stop the others from loading."""

        try:
            await self.add(args, **options)
        except Exception:
            logger.exception('failed to load "%s" from %s', args.get("driver"), self._persist_collection)

    async def cleanup(self) -> None:
        tasks = [asyncio.create_task(self.remove(id_, persisted_data=False)) for id_ in self._instances]
        if tasks:
            await asyncio.wait(tasks)

    @staticmethod
    def load_driver(driver: str) -> type[T]:
        try:
            return dynload_utils.load_attr(driver)
        except dynload_utils.DynloadError as e:
            raise DriverLoadError(str(e)) from e

    def create_instance(self, driver_class: type[T], args: dict[str, Any], **extra_fields) -> T:
        fields, params = driver_class.split_args(args)

        return driver_class.create(args["driver"], fields | extra_fields, params, args.get("id"))

    async def init_instance(self, instance: T) -> None:
        pass

    async def cleanup_instance(self, instance: T) -> None:
        pass
