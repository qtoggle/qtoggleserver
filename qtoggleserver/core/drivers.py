import asyncio
import copy
import hashlib
import inspect
import logging
import secrets

from annotationlib import Format
from collections.abc import Mapping, ValuesView
from importlib import metadata
from types import NoneType
from typing import Any, Self, TypeAliasType, Union, get_args, get_origin

from qtoggleserver import persist
from qtoggleserver.core import attrdefs as core_attrdefs
from qtoggleserver.utils import dynload as dynload_utils
from qtoggleserver.utils import json as json_utils


logger = logging.getLogger(__name__)

# What users may choose as an id
ID_PATTERN = r"^[a-zA-Z_][a-zA-Z0-9_.-]{0,63}$"

_SIMPLE_ATTRDEFS = {
    bool: {"type": "boolean"},
    int: {"type": "number", "integer": True},
    float: {"type": "number"},
    str: {"type": "string"},
}


class DriverLoadError(Exception):
    pass


class DuplicateDriverID(Exception):
    pass


class InvalidParamError(Exception):
    def __init__(self, reason: str, name: str | None) -> None:
        self.reason: str = reason  # `invalid`, `missing` or `unexpected`
        self.name: str | None = name

        super().__init__(f"{reason} param {name}" if name else "invalid params")


class DriverProfileError(Exception):
    """An instance can't use the profile that it asks for."""


class DriverProfileInUse(Exception):
    """A profile can't be removed, or changed so, because of the instances that use it."""

    def __init__(
        self, profile: DriverProfile, instances: list[DriverMixin], cause: InvalidParamError | None = None
    ) -> None:
        self.instances: list[DriverMixin] = instances
        self.cause: InvalidParamError | None = cause  # what would be wrong with the params of the first one

        names = ", ".join(str(i) for i in instances)
        super().__init__(
            f"{profile} is used by {names}" + (f", which would get wrong params: {cause}" if cause else "")
        )


class ReservedParamError(Exception):
    def __init__(self, names: set[str]) -> None:
        super().__init__(f"Reserved names used as params: {', '.join(sorted(names))}")


def _get_init_params(cls: type) -> Mapping[str, inspect.Parameter]:
    return inspect.signature(cls.__init__, annotation_format=Format.FORWARDREF).parameters


def _hint_to_attrdef(hint: Any) -> dict[str, Any]:
    """Return the attrdef of a type hint. Whatever a hint can't describe, such as `Any`, gives an empty one."""

    if isinstance(hint, TypeAliasType):
        hint = hint.__value__
    if isinstance(hint, type) and hint in _SIMPLE_ATTRDEFS:
        return dict(_SIMPLE_ATTRDEFS[hint])

    origin, args = get_origin(hint), get_args(hint)
    if origin is list:
        return {"type": "list", "items": _hint_to_attrdef(args[0])}
    if origin is dict and args[0] is str:
        return {"type": "object", "values": _hint_to_attrdef(args[1])}
    if origin is Union:
        variants = [_hint_to_attrdef(a) for a in args if a is not NoneType]
        attrdef = variants[0] if len(variants) == 1 else {"type": "union", "variants": variants}
        return attrdef | {"nullable": True} if NoneType in args else attrdef

    return {}


def _make_random_id(prefix: str) -> str:
    return f"{prefix}_{secrets.token_hex(4)}"


class DriverMixin:
    """What all configurable drivers share: an id, and the driver path and params they were created with."""

    # What users see when they choose a driver. Subclasses don't inherit these; the name defaults to the class name.
    DISPLAY_NAME: str | None = None
    DESCRIPTION: str | None = None

    # Starts the random ids
    ID_PREFIX = "driver"

    # What the base class itself takes, such as a name; everything else is a param of the driver
    BASE_FIELDS: tuple[str, ...] = ()

    # What the type hints don't tell about the params, by name; each driver class adds to its parents' ones. A callable
    # is called with the driver class, and `None` instead of a definition leaves the param out.
    PARAMS: dict[str, dict[str, Any] | None] = {}

    # Set by `create()`, before `__init__`; classes with a single instance may set their own `_id`
    _id: str | None = None
    _driver: str | None = None
    _params: dict[str, Any] | None = None
    _profile_id: str | None = None
    _error: str | None = None  # why it couldn't be created, for the ones that only stand for a saved instance

    def __init__(self) -> None:
        self._id = self._id or self.make_random_id()

    @classmethod
    def make_random_id(cls) -> str:
        return _make_random_id(cls.ID_PREFIX)

    @classmethod
    def get_driver_display_name(cls) -> str:
        return vars(cls).get("DISPLAY_NAME") or cls.__name__  # `vars()` leaves out what the parents define

    @classmethod
    def split_args(cls, args: dict[str, Any]) -> tuple[dict[str, Any], dict[str, Any]]:
        """Split `args` into base fields and params. Params may be in `params`, next to the fields, or both."""

        # COMPAT: params next to the fields come from config files and backups of older versions
        fields = {k: v for k, v in args.items() if k in cls.BASE_FIELDS}
        params = {k: v for k, v in args.items() if k not in (*cls.BASE_FIELDS, "id", "driver", "profile_id", "params")}

        return fields, params | args.get("params", {})

    @classmethod
    def create(
        cls,
        driver: str,
        fields: dict[str, Any],
        params: dict[str, Any],
        id_: str | None = None,
        profile: DriverProfile | None = None,
    ) -> Self:
        """Create an instance that knows its driver path and params. Without an `id_`, it gets a random one. The params
        of its `profile` only go to the constructor."""

        own_params = params
        if profile:
            params = profile.get_params() | params

        reserved = params.keys() & {"id", "driver", *cls.BASE_FIELDS}
        if reserved:
            raise ReservedParamError(reserved)

        instance = cls.__new__(cls)
        instance._id = id_
        instance._driver = driver
        instance._params = copy.deepcopy(own_params)
        instance._profile_id = profile.get_id() if profile else None

        # The defaults of missing params come from the constructors; only those inside params are filled in here
        attrdefs = cls.get_params_attrdef()["properties"]
        params = {n: core_attrdefs.fill_defaults(attrdefs.get(n, {}), v) for n, v in params.items()}

        # Drivers get their own copy of the params, which they may change
        instance.__init__(**fields, **copy.deepcopy(params))

        return instance

    @classmethod
    def get_params_attrdef(cls) -> dict[str, Any]:
        """Return the attrdef of the params, as an object. What isn't described, at any depth, has no `type`."""

        attrdefs = cls._get_signature_attrdefs()
        for c in reversed(cls.__mro__):
            for name, fields in c.__dict__.get("PARAMS", {}).items():
                if name not in attrdefs:
                    # Drivers may take fewer params than their parents, so warn only about wrong names
                    if name not in _get_init_params(c):
                        logger.warning("%s describes param %s, which %s doesn't take", c.__name__, name, cls.__name__)
                elif fields is None:
                    attrdefs.pop(name)
                else:
                    attrdef = attrdefs[name]
                    if "type" in fields:  # it replaces what the type hint told
                        attrdef = {f: attrdef[f] for f in ("nullable", "required", "default") if f in attrdef}
                    attrdefs[name] = attrdef | {f: v(cls) if callable(v) else v for f, v in fields.items()}

        return copy.deepcopy({"type": "object", "properties": attrdefs})

    @classmethod
    def restore_hidden_params(cls, params: dict[str, Any], stored: dict[str, Any]) -> dict[str, Any]:
        """Return `params` with the values that `get_params()` hid taken from the `stored` ones."""

        return core_attrdefs.restore_hidden(cls.get_params_attrdef()["properties"], params, stored)

    @classmethod
    def check_params(cls, params: dict[str, Any], partial: bool = False) -> None:
        """Raise `InvalidParamError` if the driver doesn't take `params`. With `partial`, any of them may be missing."""

        schema = core_attrdefs.to_schema(cls.get_params_attrdef())
        if partial:
            schema.pop("required", None)

        error = json_utils.find_schema_error(params, schema)
        if error:
            raise InvalidParamError(*error)

    @classmethod
    def _get_signature_attrdefs(cls) -> dict[str, dict[str, Any]]:
        """Return what the signatures of the constructors tell about the params, by name."""

        attrdefs = {}
        for c in cls.__mro__:
            if "BASE_FIELDS" in c.__dict__:  # the base class, such as `Peripheral`, has no params
                break
            if "__init__" not in c.__dict__:
                continue

            parameters = list(_get_init_params(c).values())[1:]  # without `self`
            for p in parameters:
                if p.kind in (p.VAR_POSITIONAL, p.VAR_KEYWORD) or p.name in cls.BASE_FIELDS:
                    continue
                attrdef = _hint_to_attrdef(p.annotation)
                if p.default is p.empty:
                    attrdef["required"] = True
                elif p.default is not None:
                    attrdef["default"] = p.default
                attrdefs.setdefault(p.name, attrdef)

            if not any(p.kind is p.VAR_KEYWORD for p in parameters):  # its parents get nothing more
                break

        return attrdefs

    def get_id(self) -> str:
        return self._id

    def get_driver(self) -> str:
        return self._driver or f"{self.__class__.__module__}.{self.__class__.__name__}"

    def get_error(self) -> str | None:
        return self._error

    def get_profile_id(self) -> str | None:
        return self._profile_id

    def get_params(self, hide_sensitive: bool = False) -> dict[str, Any]:
        """Return the params, without those of the profile, optionally telling only whether the sensitive ones are
        set."""

        params = self._params or {}
        if hide_sensitive:
            params = core_attrdefs.hide_sensitive(self.get_params_attrdef()["properties"], params)

        return params

    def use_profile(self, profile: DriverProfile) -> None:
        """Take the params of a profile from there, instead of keeping own copies of them. The values must be the same,
        so that the instance can go on running."""

        self._profile_id = profile.get_id()
        self._params = {n: v for n, v in self.get_params().items() if n not in profile.get_params()}

    def to_json(self, hide_sensitive: bool = True) -> dict[str, Any]:
        """Describe the instance to API clients. The base class of each kind of driver adds its own fields."""

        return {
            "id": self.get_id(),
            "driver": self.get_driver(),
            "driver_display_name": self.get_driver_display_name(),
            "profile_id": self.get_profile_id(),
            "params": self.get_params(hide_sensitive),
            "error": self.get_error(),
        }

    def to_persisted(self) -> dict[str, Any]:
        persisted = {"driver": self.get_driver(), "params": self.get_params()}
        if self._profile_id:  # versions that don't know profiles would take it for a param
            persisted["profile_id"] = self._profile_id

        return persisted


class UnavailableMixin:
    """Stands for a saved instance that couldn't be created, for example because its driver is missing. It does nothing,
    but keeps what was saved."""

    _driver_class: type[DriverMixin] | None = None

    def set_unavailable(
        self,
        driver_class: type[DriverMixin] | None,
        params: dict[str, Any],
        profile_id: str | None,
        error: Exception,
    ) -> None:
        self._driver_class = driver_class
        self._params = copy.deepcopy(params)
        self._profile_id = profile_id
        self._error = str(error) or error.__class__.__name__

    def get_params(self, hide_sensitive: bool = False) -> dict[str, Any]:
        return hide_params(self._driver_class, self._params) if hide_sensitive else self._params

    def get_driver_display_name(self) -> str:
        return get_driver_label(self.get_driver(), self._driver_class)


def get_driver_label(driver: str, driver_class: type[DriverMixin] | None) -> str:
    return driver_class.get_driver_display_name() if driver_class else driver.rpartition(".")[-1]


def hide_params(driver_class: type[DriverMixin] | None, params: dict[str, Any]) -> dict[str, Any]:
    """Hide the sensitive params. Without a driver, that's all of them, since any may be a secret."""

    if driver_class:
        attrdefs = driver_class.get_params_attrdef()["properties"]
    else:
        attrdefs = {name: {"sensitive": True} for name in params}

    return core_attrdefs.hide_sensitive(attrdefs, params)


class DriverProfile:
    """A named group of params, which the instances of one driver can share. It may lack some params of the driver."""

    ID_PREFIX = "profile"

    def __init__(
        self,
        id_: str,
        driver: str,
        driver_class: type[DriverMixin] | None,
        params: dict[str, Any],
        display_name: str = "",
        error: str | None = None,
    ) -> None:
        self._id: str = id_
        self._driver: str = driver
        self._driver_class: type[DriverMixin] | None = driver_class  # `None` if it can't be loaded
        self._params: dict[str, Any] = copy.deepcopy(params)
        self._display_name: str = display_name
        self._error: str | None = error

    def __str__(self) -> str:
        return f"profile {self._display_name} ({self._id})" if self._display_name else f"profile {self._id}"

    def get_id(self) -> str:
        return self._id

    def get_driver(self) -> str:
        return self._driver

    def get_display_name(self) -> str:
        return self._display_name

    def get_params(self, hide_sensitive: bool = False) -> dict[str, Any]:
        return hide_params(self._driver_class, self._params) if hide_sensitive else self._params

    def get_error(self) -> str | None:
        """Tell why its driver can't be loaded, if so."""

        return self._error

    def is_for(self, driver: str, driver_class: type[DriverMixin]) -> bool:
        """Tell if instances of a driver can use the profile. The same driver may have several paths."""

        return self._driver == driver or self._driver_class is driver_class

    def to_json(self, hide_sensitive: bool = True) -> dict[str, Any]:
        return {
            "id": self._id,
            "driver": self._driver,
            "driver_display_name": get_driver_label(self._driver, self._driver_class),
            "display_name": self._display_name,
            "params": self.get_params(hide_sensitive),
            "error": self.get_error(),
        }

    def to_persisted(self) -> dict[str, Any]:
        return {"driver": self._driver, "display_name": self._display_name, "params": self._params}


class DriverManager[T: DriverMixin]:
    """Creates, saves and loads the instances of one kind of driver, such as peripherals."""

    # Stands for what can't be created; it also derives from `UnavailableMixin`
    UNAVAILABLE_CLASS: type[T]

    def __init__(self, kind: str, entry_point_group: str | None = None) -> None:
        self._kind: str = kind
        prefix = kind.replace("-", "_")
        self._persist_collection: str = f"{prefix}s"
        self._profiles_collection: str = f"{prefix}_profiles"
        self._entry_point_group: str | None = entry_point_group
        self._registered_drivers: set[str] = set()
        self._instances: dict[str, T] = {}
        self._profiles: dict[str, DriverProfile] = {}

        # Held by whoever changes instances or profiles, which takes several steps
        self.lock: asyncio.Lock = asyncio.Lock()

    def __str__(self) -> str:
        return f"{self._kind} manager"

    def get_kind(self) -> str:
        """Return what the manager has, as in the names of events, such as `event-handler`."""

        return self._kind

    def get_all(self) -> ValuesView[T]:
        return self._instances.values()

    def get(self, id_: str) -> T | None:
        return self._instances.get(id_)

    async def add(self, args: dict[str, Any], persisted_data: bool = True) -> T:
        """Create an instance from `args`, which hold its driver, base fields and params, and its id if it had one."""

        logger.debug('creating instance of driver "%s"', args["driver"])
        try:
            self.check_params(args)
        except InvalidParamError as e:
            # Not a reason to refuse saved params: an upgrade of the driver may have changed what it takes
            logger.warning('driver "%s" got wrong params: %s', args["driver"], e)

        instance = self.create_instance(self.load_driver(args["driver"]), args)
        try:
            await self.init_instance(instance)
        except BaseException:  # also when cancelled
            self.release_instance(instance)
            raise
        self._instances[instance.get_id()] = instance

        if persisted_data:
            await self.update(instance)

        return instance

    async def add_or_keep(self, args: dict[str, Any], persisted_data: bool = True) -> T:
        """Like `add()`, but if the instance can't be created, add one that stands for it, so that users can see it."""

        try:
            return await self.add(args, persisted_data)
        except DuplicateDriverID:
            raise
        except Exception as e:
            logger.exception('failed to load "%s" from %s', args["driver"], self._persist_collection)
            error = e

        fields, params = self.UNAVAILABLE_CLASS.split_args(args)
        base_args = fields | {"id": args.get("id"), "driver": args["driver"]}
        instance = self.create_instance(self.UNAVAILABLE_CLASS, base_args)
        try:
            driver_class = self._load_described_driver(args["driver"])
        except Exception:
            driver_class = None
        try:
            instance.set_unavailable(driver_class, params, args.get("profile_id"), error)
        except BaseException:
            self.release_instance(instance)
            raise
        self._instances[instance.get_id()] = instance

        if persisted_data:
            await self.update(instance)

        return instance

    async def restore(self, args: dict[str, Any], stored: dict[str, Any]) -> T:
        """Add an instance from a backup, even if it can't run now. Its hidden params come from the `stored` ones."""

        return await self.add_or_keep(self._restore_hidden_params_anyway(args, stored))

    def _restore_hidden_params_anyway(self, args: dict[str, Any], stored: dict[str, Any]) -> dict[str, Any]:
        """Like `restore_hidden_params()`, but works without the driver, too."""

        try:
            return self.restore_hidden_params(args, stored)
        except Exception:
            # A value that looks hidden may be an actual one, so it stays if there's nothing to replace it with
            hidden = hide_params(None, stored)
            params = {n: stored[n] if n in stored and v == hidden[n] else v for n, v in args["params"].items()}
            return args | {"params": params}

    async def get_drivers(self) -> list[dict[str, Any]]:
        """Describe the drivers that installed packages list as entry points, if there is a group for them, and the
        other ones in use."""

        used = {i.get_driver() for i in (*self._instances.values(), *self._profiles.values())}

        # Loading all addons may take seconds
        return await asyncio.to_thread(self._describe_drivers, used)

    def register_driver[C: type[DriverMixin]](self, driver_class: C) -> C:
        """Add a driver to the available ones, without an entry point. May be used as a class decorator."""

        self._registered_drivers.add(f"{driver_class.__module__}.{driver_class.__qualname__}")

        return driver_class

    def _describe_drivers(self, used: set[str]) -> list[dict[str, Any]]:
        entry_points = metadata.entry_points(group=self._entry_point_group) if self._entry_point_group else ()
        listed = self._registered_drivers | {ep.value.replace(":", ".") for ep in entry_points}

        drivers = []
        for driver in sorted(listed | used):
            info = {"driver": driver, "display_name": driver.rpartition(".")[-1], "description": None}
            try:
                driver_class = self.load_driver(driver)
                info["display_name"] = driver_class.get_driver_display_name()
                info["description"] = vars(driver_class).get("DESCRIPTION")
                info["params"] = core_attrdefs.to_json(driver_class.get_params_attrdef())
                json_utils.dumps(info)  # one driver with an odd default must not break the whole list
            except Exception as e:
                logger.warning('failed to describe driver "%s"', driver, exc_info=True)
                info = info | {"params": None, "error": str(e)}
            drivers.append(info)

        return drivers

    def check_params(self, args: dict[str, Any]) -> None:
        driver_class = self.load_driver(args["driver"])
        _, params = driver_class.split_args(args)
        if profile := self._get_profile_for(driver_class, args):
            params = profile.get_params() | params
        driver_class.check_params(params)

    def restore_hidden_params(self, args: dict[str, Any], stored: dict[str, Any]) -> dict[str, Any]:
        """Return `args` with the hidden values of their `params` taken from the `stored` ones."""

        driver_class = self.load_driver(args["driver"])
        return args | {"params": driver_class.restore_hidden_params(args["params"], stored)}

    async def remove(self, id_: str, persisted_data: bool = True) -> None:
        instance = self._instances[id_]

        if not isinstance(instance, UnavailableMixin):  # those were never initialized
            await self.cleanup_instance(instance)
        self._instances.pop(id_)
        self.release_instance(instance)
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
                await self.add_or_keep(old_args)
            except Exception:
                logger.critical('failed to put "%s" back', id_, exc_info=True)
            raise

        if instance.get_id() != id_:
            await persist.remove(self._persist_collection, filt={"id": id_})

        return instance

    async def rebuild(self, instance: T, args: dict[str, Any]) -> T:
        """Replace a running instance with one made from `args`, and tell consumers about it."""

        instance = await self.replace(instance.get_id(), args)
        await self.trigger_update(instance)

        return instance

    async def trigger_update(self, instance: T) -> None:
        """Tell consumers that an instance has changed."""

    # COMPAT: for config files of servers < 0.42, along with `convert_config_args()` and `_make_config_id()`
    async def import_config(self, base_class: type[T], entries: list[dict[str, Any]]) -> None:
        """Save the instances of the config file, where older versions had them. This happens only once, so that those
        removed later don't come back."""

        if not entries:
            return

        kind = f"{self._kind}s".replace("-", " ")
        imported_key = f"{self._persist_collection}_config_imported"
        if await persist.get_value(imported_key):
            logger.warning("ignoring the %s in the config file, since they have already been imported", kind)
            return

        records = {}
        for entry in entries:
            try:
                args = self.convert_config_args(entry)
                fields, params = base_class.split_args(args)
                id_ = args.get("id") or self._make_config_id(base_class, args["driver"], params)
                record = {"driver": args["driver"], "params": params} | fields
            except Exception:
                logger.exception("failed to import one of the %s from the config file", kind)
                continue

            if id_ in records:
                logger.error('ignoring "%s", which is more than once among the %s in the config file', id_, kind)
                continue
            records[id_] = record

        for id_, record in records.items():
            await persist.replace(self._persist_collection, id_, record)

        await persist.set_value(imported_key, True)
        logger.info("imported %d %s from the config file, which can be removed from there", len(records), kind)

    def convert_config_args(self, args: dict[str, Any]) -> dict[str, Any]:
        """Turn an entry of the config file into what `add()` takes. Its driver may be missing for now."""

        return args

    @classmethod
    def _make_config_id(cls, base_class: type[T], driver: str, params: dict[str, Any]) -> str:
        """Derive the id of an unnamed instance from the config file. Importing it again must give the same one."""

        def reorder(d: dict) -> tuple:
            return tuple((k, reorder(v)) if isinstance(v, dict) else v for k, v in sorted(d.items()))

        try:
            driver_class = cls.load_driver(driver)
            driver = f"{driver_class.__module__}.{driver_class.__name__}"
        except Exception as e:
            logger.debug('using the path of driver "%s" as it is: %s', driver, e)

        # Peripherals had the same ids before they were saved
        to_hash = f"{driver}:None:{reorder(params)}"
        return f"{base_class.ID_PREFIX}_{hashlib.sha256(to_hash.encode()).hexdigest()[:8]}"

    def get_all_profiles(self) -> ValuesView[DriverProfile]:
        return self._profiles.values()

    def get_profile(self, id_: str) -> DriverProfile | None:
        return self._profiles.get(id_)

    async def add_profile(self, args: dict[str, Any]) -> DriverProfile:
        """Create and save a profile from `args`, which hold its driver, params and display name, and its id if it had
        one. Raise `InvalidParamError` if the driver doesn't take one of the params."""

        self.load_driver(args["driver"]).check_params(args.get("params", {}), partial=True)

        id_ = args.get("id") or self._make_profile_id()
        if id_ in self._profiles:
            raise DuplicateDriverID(f"Profile {id_} already exists")

        profile = self._create_profile(args | {"id": id_})
        await persist.replace(self._profiles_collection, id_, profile.to_persisted())
        logger.debug("%s added", profile)

        return profile

    def get_dependent_instances(self, id_: str) -> list[T]:
        return [i for i in self._instances.values() if i.get_profile_id() == id_]

    def get_matching_instances(self, id_: str) -> list[T]:
        """Return the instances that use no profile, but have the same values as this one for all its params."""

        profile = self._profiles[id_]
        params = profile.get_params()
        if not params:
            return []

        return [
            i
            for i in self._instances.values()
            if not i.get_profile_id()
            and i.get_driver() == profile.get_driver()
            and json_utils.equals({n: v for n, v in i.get_params().items() if n in params}, params)
        ]

    async def use_profile(self, id_: str, instances: list[T]) -> None:
        """Make matching instances use a profile. They get the same params as before, so they aren't rebuilt."""

        profile = self._profiles[id_]
        for instance in instances:
            instance.use_profile(profile)
            await self.update(instance)
            logger.debug("%s now uses %s", instance, profile)
            await self.trigger_update(instance)

    async def update_profile(self, id_: str, args: dict[str, Any]) -> DriverProfile:
        """Change the display name or the params of a profile, and rebuild the instances whose params change with it.
        Raise `DriverProfileInUse` if some of them would become wrong. Hidden params stay as they are."""

        old = self._profiles[id_]
        args = old.to_persisted() | args | {"id": id_, "driver": old.get_driver()}
        args = self._restore_hidden_params_anyway(args, old.get_params())
        params_changed = not json_utils.equals(old.get_params(), args["params"])

        affected = []
        if params_changed:
            driver_class = self.load_driver(old.get_driver())
            driver_class.check_params(args["params"], partial=True)
            affected = self._get_affected_instances(old, args["params"], driver_class)

        profile = self._create_profile(args)
        await persist.replace(self._profiles_collection, id_, profile.to_persisted())
        logger.debug("%s updated", profile)

        await self._rebuild_dependent_instances(affected)

        return profile

    async def _rebuild_dependent_instances(self, instances: list[T]) -> None:
        """Rebuild instances after their profile has changed."""

        for instance in instances:
            try:
                await self.rebuild(instance, instance.to_persisted() | {"id": instance.get_id()})
            except Exception:
                logger.exception("failed to rebuild %s after a change of its profile", instance)
                # It's still there, but no longer runs as it did
                if instance := self._instances.get(instance.get_id()):
                    await self.trigger_update(instance)

    async def restore_profiles(self, records: list[dict[str, Any]]) -> None:
        """Replace all profiles with those of a backup, even if their drivers are missing. Rebuild the instances that
        get other params, or can no longer use their profile."""

        old_profiles = self._profiles
        old_params = {i.get_id(): self._get_profile_params(i) for i in self._instances.values()}

        self._profiles = {}
        for args in records:
            args = {"params": {}} | args
            id_ = args.get("id") or self._make_profile_id()
            if id_ in self._profiles:
                logger.error("skipping profile %s, which is more than once in the backup", id_)
                continue
            old = old_profiles.get(id_)
            args = self._restore_hidden_params_anyway(args, old.get_params() if old else {})
            self._create_profile(args | {"id": id_})

        for id_ in old_profiles.keys() - self._profiles.keys():
            await persist.remove(self._profiles_collection, filt={"id": id_})
        for id_, profile in self._profiles.items():
            await persist.replace(self._profiles_collection, id_, profile.to_persisted())

        affected = []
        for instance in list(self._instances.values()):
            if not json_utils.equals(old_params[instance.get_id()], self._get_profile_params(instance)):
                affected.append(instance)
        await self._rebuild_dependent_instances(affected)

    def _get_profile_params(self, instance: T) -> dict[str, Any] | None:
        """Return what an instance gets from its profile, or `None` if there's no such profile for it."""

        try:
            profile = self._get_profile_for(
                self.load_driver(instance.get_driver()),
                {"driver": instance.get_driver(), "profile_id": instance.get_profile_id()},
            )
        except Exception:
            return None

        own = instance.get_params()
        return {n: v for n, v in profile.get_params().items() if n not in own} if profile else {}

    def get_merged_params(self, instance: T) -> dict[str, Any]:
        """Return the params that an instance runs with: those of its profile, if it can use it, and its own ones."""

        return (self._get_profile_params(instance) or {}) | instance.get_params()

    def _make_profile_id(self) -> str:
        while (id_ := _make_random_id(DriverProfile.ID_PREFIX)) in self._profiles:
            pass

        return id_

    def _get_affected_instances(
        self, profile: DriverProfile, new_params: dict[str, Any], driver_class: type[T]
    ) -> list[T]:
        """Return the instances whose merged params change with a profile, after making sure that none becomes wrong."""

        affected, broken, cause = [], [], None
        for instance in self.get_dependent_instances(profile.get_id()):
            if not profile.is_for(instance.get_driver(), driver_class):  # it doesn't get the params anyway
                continue

            old_merged = profile.get_params() | instance.get_params()
            new_merged = new_params | instance.get_params()
            if json_utils.equals(old_merged, new_merged):
                continue

            affected.append(instance)
            try:
                driver_class.check_params(new_merged)
            except InvalidParamError as e:
                try:
                    driver_class.check_params(old_merged)
                except InvalidParamError:  # it was already wrong
                    continue
                broken.append(instance)
                cause = cause or e

        if broken:
            raise DriverProfileInUse(profile, broken, cause)

        return affected

    async def remove_profile(self, id_: str) -> None:
        """Remove a profile, or raise `DriverProfileInUse` if any instance uses it, even one that can't run now."""

        profile = self._profiles[id_]
        if instances := self.get_dependent_instances(id_):
            raise DriverProfileInUse(profile, instances)

        del self._profiles[id_]
        await persist.remove(self._profiles_collection, filt={"id": id_})
        logger.debug("%s removed", profile)

    def _create_profile(self, args: dict[str, Any]) -> DriverProfile:
        driver_class, error = None, None
        try:
            driver_class = self._load_described_driver(args["driver"])
        except Exception as e:
            error = str(e)

        profile = DriverProfile(
            args["id"], args["driver"], driver_class, args.get("params", {}), args.get("display_name", ""), error
        )
        self._profiles[profile.get_id()] = profile

        return profile

    def _get_profile_for(self, driver_class: type[T], args: dict[str, Any]) -> DriverProfile | None:
        """Return the profile that an instance made from `args` uses, if any."""

        id_ = args.get("profile_id")
        if not id_:
            return None

        profile = self._profiles.get(id_)
        if not profile:
            raise DriverProfileError(f"There is no profile {id_}")
        if not profile.is_for(args["driver"], driver_class):
            raise DriverProfileError(f"The {profile} is for another driver")

        return profile

    async def load(self) -> None:
        self._profiles = {}
        for args in await persist.query(self._profiles_collection):
            try:
                self._create_profile(args)
            except Exception:
                logger.exception("failed to load profile %s", args.get("id"))

        for args in await persist.query(self._persist_collection):
            try:
                await self.add_or_keep(args, persisted_data=False)
            except Exception:  # a bad one must not stop the others from loading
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

    def _load_described_driver(self, driver: str) -> type[T]:
        """Load a driver that can describe its params. Without that, it's as good as missing."""

        driver_class = self.load_driver(driver)
        driver_class.get_params_attrdef()

        return driver_class

    def create_instance(self, driver_class: type[T], args: dict[str, Any]) -> T:
        # Checked before creating it, since some drivers open connections as soon as they are created
        id_ = args.get("id")
        if id_ in self._instances:
            raise DuplicateDriverID(f"{driver_class.ID_PREFIX} {id_} already exists")

        # Random ids are short, so one may be taken
        while not id_ or id_ in self._instances:
            id_ = driver_class.make_random_id()

        fields, params = driver_class.split_args(args)

        return driver_class.create(args["driver"], fields, params, id_, self._get_profile_for(driver_class, args))

    def release_instance(self, instance: T) -> None:
        """Give up what `create_instance()` has reserved. Called when the instance is removed, or can't be added."""

    async def init_instance(self, instance: T) -> None:
        pass

    async def cleanup_instance(self, instance: T) -> None:
        pass
