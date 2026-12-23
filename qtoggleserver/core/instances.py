import asyncio
import logging

from collections.abc import ValuesView
from typing import Any

from qtoggleserver import persist
from qtoggleserver.utils import dynload as dynload_utils
from qtoggleserver.utils.driver import DriverMixin


logger = logging.getLogger(__name__)


class DriverLoadError(Exception):
    pass


class DuplicateInstance(Exception):
    pass


class InstanceManager[T: DriverMixin]:
    """Creates, saves and loads the instances of one kind of driver, such as peripherals."""

    def __init__(self, collection: str) -> None:
        self._collection: str = collection
        self._instances: dict[str, T] = {}

    def get_all(self) -> ValuesView[T]:
        return self._instances.values()

    def get(self, id_: str) -> T | None:
        return self._instances.get(id_)

    async def add(self, args: dict[str, Any], persisted_data: bool = True, **options) -> T:
        """Create an instance from `args`, which hold its driver, base fields and params, and its id if it had one.
        The `options` go to `create_instance()`."""

        instance = self.create_instance(self.load_driver(args["driver"]), args, **options)
        id_ = instance.get_id()
        if id_ in self._instances:
            raise DuplicateInstance(f"{instance} already exists")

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
            await persist.remove(self._collection, filt={"id": id_})

    async def update(self, instance: T) -> None:
        """Save an instance that has changed."""

        await persist.replace(self._collection, instance.get_id(), instance.to_persisted())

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
            await persist.remove(self._collection, filt={"id": id_})

        return instance

    async def load(self) -> None:
        for args in await persist.query(self._collection):
            await self.try_add(args, persisted_data=False)

    async def try_add(self, args: dict[str, Any], **options) -> None:
        """Add an instance at startup, where a bad one must not stop the others from loading."""

        try:
            await self.add(args, **options)
        except Exception:
            logger.exception('failed to load "%s" from %s', args.get("driver"), self._collection)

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

    def create_instance(self, driver_class: type[T], args: dict[str, Any]) -> T:
        fields, params = driver_class.split_args(args)

        return driver_class.create(args["driver"], fields, params, args.get("id"))

    async def init_instance(self, instance: T) -> None:
        pass

    async def cleanup_instance(self, instance: T) -> None:
        pass
