# qToggleServer – Development Guide

## Environment

The Python virtualenv lives at `.venv` in the repo root. Activate it with `source .venv/bin/activate` before running any Python commands. If the virtualenv exists, do not attempt to install `uv`, `pip`, or other tools globally — they are already available inside `.venv`.

## Commands

```bash
uv sync --extra opt          # install all deps including optional (postgres, mongo, redis)
uv run pytest                # run all tests
uv run pytest tests/unit/qtoggleserver/core/test_ports.py::test_name   # single test
ruff check qtoggleserver     # lint
ruff format qtoggleserver    # format
```

Pre-commit hooks run `ruff check` and `ruff format` automatically.

Old frontend (run from `qtoggleserver/frontend/`), served at `/frontend/`:
```bash
npm ci                          # install deps
npx webpack --mode production   # build, output goes to dist/
npx eslint js/                  # lint JS
QUI_PATH=/path/to/qui npx webpack --mode development  # dev build with local QUI checkout
```

UI (Vue 3 + TypeScript, run from `qtoggleserver/frontend/ui/`), served at `/ui/` next to the old one:
```bash
npm ci                 # install deps
npm run dev            # dev server at http://localhost:5173/ui/, proxies /api to QTOGGLESERVER_URL (default 127.0.0.1:8888)
npm run build          # type check, then build into dist/ (served by qtoggleserver/frontend/web.py)
npm run lint && npm run typecheck && npm test
npm run e2e            # build, then run the Playwright tests in parallel; each worker starts its own servers (8900+)
npm run icons          # rebuild public/icons/ from icons/launcher-icon.svg (needs inkscape, rsvg-convert, magick)
```

## Architecture

qToggleServer is a [qToggle protocol](https://github.com/qtoggle/docs) server. The HTTP API implementation derives largely from the [qToggle API 1.4 spec](https://github.com/qtoggle/docs/wiki/The-qToggle-API-1.4). The main concepts:

- **Ports** (`qtoggleserver/core/ports.py`) — the central abstraction. A port has a boolean or number value and a set of attributes. `BasePort` is the base class. The ports of hardware drivers subclass `PeripheralPort` and belong to a peripheral.
- **Peripherals** (`qtoggleserver/peripherals/`) — hardware devices that own one or more ports. Subclass `Peripheral` and implement `make_port_args()` to declare ports. Peripherals are saved, not configured: those in the config file of an older version are imported once. The `ports` in such a file become one peripheral for each driver, through `convert_config_ports()`. GPIO drivers, also those of addons, subclass the classes in `lib/gpio.py`, which set up a pin only when its own params have changed. What must outlive a change of params, which replaces the whole peripheral, goes from the old one to the new one in `take_over()`. Peripherals may run blocking I/O with `run_threaded()`, in a thread of their own.
- **Configurable drivers** (`qtoggleserver/core/drivers.py`) — `DriverMixin` gives a driver instance its id, driver path and params. `DriverManager` creates, replaces, saves and loads the instances of one kind of driver; peripherals and event handlers use it. What can't be created, such as when its driver is missing, is kept as an instance of the manager's `UNAVAILABLE_CLASS`, whose `get_error()` tells why. A manager also has the driver profiles of its kind (`DriverProfile`): named params that several instances of a driver use, through their `profile_id`. `get_params()` gives only an instance's own params; the merged ones go to the constructor.
- **Device** (`qtoggleserver/core/device/`) — represents the local device. Attributes are module-level variables in `device/attrs.py`; `device/__init__.py` loads/saves/resets them via `persist`.
- **Slaves** (`qtoggleserver/slaves/`) — remote qToggle devices proxied over HTTP. Master discovers and manages slave ports alongside local ports.
- **Expressions** (`qtoggleserver/core/expressions/`) — expression language evaluated per-port. Ports can have `expression`, `transform_read`, and `transform_write` fields.
- **Events / Webhooks** (`qtoggleserver/core/events/`, `qtoggleserver/core/webhooks.py`) — internal event bus; the server calls `Handler.handle_event()`, and drivers implement `process_event()`; webhooks deliver events to external URLs. Each `Handler` works through a queue of its own, one event at a time, in the background; only an `ImmediateHandler`, which can't wait, is done before `trigger()` returns. Event handlers that users add are saved, and can be off. Those in the config file of an older version are imported once, with their filters converted by `lib/filter_migration.py`. Handlers may be added at any time, so they learn what is already there in `prepare()`, before their first event. The server stops a handler, with `cleanup()`, when it is removed, changed or off, so `cleanup()` must release whatever the handler has started. `Handler.handle_fake_event()` handles a fake event, with the type and the params that the user gives, which no other handler gets; a driver that supports it implements `process_fake_event()` and says so in `supports_fake_events()`. `lib/fake_events.py` creates these events.
- **Persistence** (`qtoggleserver/persist/`) — async, pluggable storage. Drivers: JSON (default), MongoDB, PostgreSQL, Redis. Never access a driver directly; use `persist.query/insert/update/remove/get_value/set_value`.
- **Web layer** (`qtoggleserver/web/`) — Tornado HTTP server. API handlers live in `qtoggleserver/core/api/funcs/`.
- **Config** (`qtoggleserver/conf/`) — HOCON format (pyhocon). Settings accessed as `settings.<section>.<key>`.

## Addon Packages (Multi-Repo)

Most peripheral drivers, lib handlers (MQTT, webhooks templates, etc.) and protocol integrations are **not** in this repo. Each lives in its own sibling repo alongside this one, named `qtoggleserver-<addon>` (e.g. `../qtoggleserver-mqtt`, `../qtoggleserver-modbus`, `../qtoggleserver-zigbee2mqtt`), plus `../actions-common`. Each addon:
- Is an independently versioned pip package with its own `pyproject.toml`, `.venv`, and pre-commit config.
- Extends the `qtoggleserver` namespace package (e.g. `qtoggleserver/mqtt/`, `qtoggleserver/modbus/`) rather than nesting under a separate top-level package name.
- Is referenced only by dotted Python path from HOCON config (e.g. `driver = "qtoggleserver.drivers.persist.JSONDriver"`, or a handler class path), or from saved peripherals, and loaded at runtime via `dynload_utils.load_attr()` — this repo has no static import dependency on any addon.

The Docker container upgrades all installed addons when it first starts with a new server version (`docker/docker-entrypoint.sh`). When a change here breaks an addon, release the fixed addon before the server. The server itself must not know about specific addons.

If asked about a specific driver/integration (MQTT, Modbus, EQ3BT, Zigbee2MQTT, Pushover, etc.) and it's not found under `qtoggleserver/`, check the matching sibling `../qtoggleserver-<name>` repo before concluding it doesn't exist. Changes to an addon should be made and committed in that addon's own repo, not here.

The old frontend (`qui-server` dependency) has its framework source in a sibling `../qui` repo. See `QUI_PATH` above for developing against a local checkout.

## Key Conventions

### Attribute resolution on ports
`get_attr(name)` resolves in this order:
1. `attr_get_<name>()` / `attr_is_<name>()` method on the port class
2. `_<name>` instance variable
3. `attr_get_default_<name>()` / `attr_is_default_<name>()` method
4. Returns `None` (attribute unsupported)

To handle attribute writes, implement `attr_set_<name>(value)`. Declare custom attributes in the `ADDITIONAL_ATTRDEFS` class dict.

### Attribute groups and order
Attribute definitions may set `group` (a human-readable name, such as "Network") and `order` (a number). The UI groups and sorts form fields by them. Standard attributes have fixed ones, from the API 1.4 spec tables; the UI keeps them in `frontend/ui/src/attrdefs/`. Additional attributes set their own, as in `core/device/attrs.py`, `slaves/ports.py` and addon `ADDITIONAL_ATTRDEFS`. Entries in the `core.device_attrs` config can set them too, see below.

### Device attribute drivers
Attributes from the `core.device_attrs` config have drivers, which subclass `AttrDefDriver`. The driver gives the definition in its `ATTRDEF` dict, or in `get_attrdef()` if it depends on the params. The config may set any field in `CONFIG_ATTRDEFS`; its other options are the params of the driver. A wrong option leaves the attribute out, with a line in the log.

### Port ids and prefixes
Port ids match `ID_PATTERN` in `core/ports.py`: up to 256 characters, dots allowed. A dot splits an id into a prefix and the rest:
- `core/port_prefixes.py` keeps track of who reserved a prefix. Whoever has names that become prefixes reserves them there, so that `core` never has to import `slaves`. Whoever reserves a prefix must release it, also when something fails or is cancelled. Drivers do so in `release_instance()`.
- Slave ports are `<slave name>.<remote id>`. A slave has its prefix for itself: any other port with it is refused when it loads. `BasePort.get_prefix_owner()` tells whose prefix a port may use.
- Named peripherals call their ports `<peripheral name>.<port id>`, and names may have dots. Their reservation is shared: it only keeps slaves away, and other local ports, such as virtual ones, may use the same prefix.
- The API refuses what breaks a reservation with the `reserved-prefix` error and its `prefix`, as in the Master-Slave Operation 1.1 spec. Names of slaves are also checked before they are sent to the slave, with `Slave.check_name()`.
- Slaves are loaded first at startup, before any peripheral or port, and are started last. So a slave wins when old data has a clash.
- When ids change, `core_ports.rename_ports()` moves the saved settings and history of the ports. Call it after the old ports are gone and before the new ones load. `core_ports.get_unloaded_ids()` finds the saved ports that aren't loaded, such as those of a disabled peripheral.
- What belongs to a port, its settings and history, moves inside `rename_ports()`. Whatever else keeps port ids, slave names or peripheral ids, such as expressions and dashboard widgets, replaces them in a function that it registers with `add_handler()` of `core/references.py`. So `core` doesn't have to know about it. The renames of slaves and peripherals call `move_port_data()` and `references.replace()` themselves, to replace the port ids and their own name or id at once. Event handlers whose params have any of these extend `replace_references()`.
- Consumers learn about a rename from the `port-rename` event, which replaces `port-remove` and `port-add`. `PortReplaceEvents` of `utils/ports.py` sends it, along with the other events about ports that are removed and loaded again. Remove and load them without events. Call `remember()` before they are removed, `set_new_ids()` and `trigger_removed()` after their data has moved, `trigger_loaded()` for each loaded port, and always `trigger_not_loaded()` at the end.
- A renamed slave is added with its new name first, by a `slave-device-add` with the `old_name`, and only then removed with the old one. A renamed peripheral comes as a `peripheral-update` with the `old_id`. In the UI, `renamedPorts`, `renamedSlaves` and `renamedPeripherals` of the data store let open pages follow.
- Ports tell their previous ids in `old_ids`, for `core.old_port_ids_retention` seconds; `move_port_data()` adds to them. Masters use them to find renames that they have missed, each time they fetch the ports of a slave (`Slave._handle_missed_port_renames()`).
- The peripheral API refuses a peripheral with a port id that is taken (`init_ports(refuse_duplicates=True)`). At startup, only such ports are skipped.

### `core_ports.get_all()` returns a `ValuesView`
Always wrap it with `list()` before iterating across `await` points or during mutations:
```python
for port in list(core_ports.get_all()):
    await port.some_async_method()
```

### Driver params
The params of a driver are the arguments of its constructor and of its parents', except for the `BASE_FIELDS`. `get_params_attrdef()` describes them as one object attrdef. Names, types, defaults and what is required come from the type hints, so name every param in a signature and never read one from `**kwargs`. The `PARAMS` class dict adds the rest, by param name:
```python
class MyPeripheral(Peripheral):
    PARAMS = {
        "password": {"display_name": "Password", "description": "...", "sensitive": True},
        "options": {"type": "object", "properties": {...}},  # a `dict` hint can't tell this
        "timeout": {"default": lambda cls: cls.DEFAULT_TIMEOUT},  # callables get the driver class
        "method": None,  # not a param for users
    }
```
Subclasses add to their parents' `PARAMS`. What isn't described, such as a plain `dict`, has no `type` and takes any value; everything else is still checked. A driver that sets a param for its parent must leave it out with `None`.

The API refuses wrong and unknown params with `check_params()`. Saved ones load anyway, with a warning. A driver gets the defaults inside its params filled in, so it doesn't have to repeat them; the defaults of missing params come from its constructor.

Params marked `sensitive` read as `"set"` in the API and in events, through `get_params(hide_sensitive=True)`. When a client sends that back, the server keeps the value in use, its own or that of its profile; a param that is left out is gone, like any other. In a `POST`, `copy_of` names the peripheral whose hidden values to take. `GET /peripherals?secrets=true` shows the actual values, for backups only. Don't put sensitive values inside lists or maps: hidden ones can't be restored there.

`GET /peripherals/drivers` lists the available drivers with their params, and with the `DISPLAY_NAME` and the `DESCRIPTION` of their class. Give each driver both, the description as one short sentence. Subclasses don't inherit them; without a `DISPLAY_NAME`, a driver goes by its class name, and the UI shows the path of one without a `DESCRIPTION`. A package lists its drivers as entry points in its `pyproject.toml`; without that, a driver still works, but only shows up while it is in use. The name on the left is required by the format, but not used. The server's own drivers, in `drivers/peripherals/`, use the `@peripherals.register_driver` decorator instead; `startup.py` imports them:
```toml
[project.entry-points."qtoggleserver.peripherals"]
my-peripheral = "qtoggleserver.myaddon:MyPeripheral"
```

Event handlers work the same way, with calls under `/event-handlers` and with entry points in `qtoggleserver.event_handlers`.

Driver profiles are not core functionality: their calls, schemas and events live in `driver_profiles/`, which `core` must not import. The calls are the same for every kind, under `/peripheral-profiles` and `/event-handler-profiles`. Whoever changes instances or profiles must hold the `lock` of their manager; API calls do so with `@with_lock()` from `core/api/drivers.py`. In a `POST` of a profile, `copy_of_instance` names the instance whose hidden values to take. `/<profile>/matching-instances` gives the instances with the same values, which clients can't tell because of the secrets, and a `POST` there makes them use the profile without a restart.

### Dynamic class loading
Classes are referenced by dotted Python path in config and are loaded at runtime via `dynload_utils.load_attr("module.path.ClassName")`.

### Async throughout
Everything is `async`/`await` on a single Tornado event loop. Blocking I/O must run in a thread: in `Peripheral` subclasses with `run_threaded()`, which makes one call at a time, and elsewhere with `asyncio.to_thread()`.

### Type annotations
All production code requires type annotations (ruff `ANN` rules). `*args`, `**kwargs`, and `Any` return types are exempt. Line length is 120 characters.

### Compatibility code
Code that is only there for older versions of the server, or for older implementations of the API, has a comment that starts with `COMPAT:` and says what it is for, such as "for config files of servers < 0.42". `grep -rn "COMPAT:"` finds all of it, so that it can be removed one day. Mark new code of this kind the same way. This is not for the old frontend itself.

### Tests
- `tests/unit/` and `tests/integration/`, run via `pytest` with `asyncio_mode = "auto"` (no `@pytest.mark.asyncio` needed).
- `tests/integration/servers/` runs real servers, such as a master with its slave, each in a process of its own. Use it for what spans servers or restarts.
- Use `MockPersistDriver`, `MockBooleanPort`/`MockNumberPort`, and `MockPeripheral` from `tests/unit/qtoggleserver/mock/` in fixtures.
- Mock `asyncio.Lock` with `mocker.patch("asyncio.Lock")` when creating ports outside the running event loop.
- `tests/conftest.py` provides common fixtures (`mock_persist_driver`, `mock_num_port1`, etc.).

### Wording
In comments, commit messages and PR text, call devices that run an older version of the qToggle API "older implementations". Don't name a specific firmware such as espqtoggle.

### Commit messages
Follow the existing history's convention: `<area/path>: <Imperative, capitalized summary>`, no trailing period. The area is usually a module path relative to `qtoggleserver/` (`core/ports`, `peripherals`, `lib/polled`, `utils/misc`), omitted only for changes that aren't scoped to one area. Examples from `git log`:
```
core/ports: Simplify from_persisted legacy value restore code
peripherals: Avoid unnecessary persistence at startup
lib/polled: Add POLL_AFTER_WRITE
utils/misc: Add to_underscore_case
```

## Expression Language

Expressions are strings assigned to port `expression`, `transform_read`, or `transform_write` attributes. They are parsed by `qtoggleserver/core/expressions/__init__.py:parse()` and evaluated each core loop iteration. A value expression's result is written only when it differs from both its previous result and the port's last value (`BasePort.eval_and_push_write()`).

**Syntax forms:**
| Prefix | Example | Meaning |
|--------|---------|---------|
| `$port_id` | `$sensor1` | last value of port `sensor1` (pending, else the newer of last read and last written); dep `$sensor1`, flagged whenever it changes, through reads or writes |
| `$port_id?` | `$sensor1?` | last read value of port `sensor1`; dep `$sensor1?`, flagged by read changes |
| `$port_id!` | `$relay1!` | last written value of port `relay1`; dep `$relay1!`, flagged by writes that change it |
| `$port_id:attr` | `$sensor1:enabled` | attribute `enabled` of port `sensor1` |
| `$` | `$` | value of *this* port; has no deps, like `IGNCHG($)` (use `$port_id` to depend on own value) |
| `$?`, `$!` | `$?` | last read / last written value of *this* port; no deps, like `$` |
| `$:attr` | `$:enabled` | attribute of *this* port (self-reference) |
| `@port_id` | `@sensor1` | previous value of port `sensor1` (write context) |
| `#:attr` | `#:name` | attribute of the local device |
| `#slave_name:attr` | `#hub:name` | attribute of a slave device |
| `func(...)` | `ADD($a, $b)` | function call |
| literal | `42`, `true`, `"hi"` | literal value |

**Roles** (`Role` enum in `base.py`): `VALUE`, `TRANSFORM_READ`, `TRANSFORM_WRITE`, `FILTER`. Port references to other ports are only allowed in `VALUE` role; `TRANSFORM_READ`/`TRANSFORM_WRITE` may only use a plain `$`, the value being transformed (not even `$<own_id>`).

**Time dependencies** (`DEP_SECOND`, `DEP_MINUTE`, `DEP_HOUR`, `DEP_DAY`, `DEP_MONTH`, `DEP_YEAR`, `DEP_ASAP`): expressions declare which time units they depend on via `get_deps()`. The core loop re-evaluates expressions only when a relevant dep has changed.

**Implementing a new function:**
```python
from qtoggleserver.core.expressions.functions import Function, function
from qtoggleserver.core.expressions.base import EvalContext, EvalResult, Role


@function("MY_FUNC")
class MyFunc(Function):
    MIN_ARGS = 2
    MAX_ARGS = 2
    DEPS = set()  # add DEP_* constants if time-sensitive
    TRANSFORM_OK = True  # set False to disallow in transform expressions

    async def _eval(self, context: EvalContext) -> EvalResult:
        args = await self.eval_args(context)
        return args[0] + args[1]
```

The `@function("NAME")` decorator registers the class in the global `FUNCTIONS` dict. `EvalResult` is `int | float | str`.

A function must evaluate all its args on every evaluation, even the ones its result doesn't use. Otherwise stateful functions such as `HELD` or `RISING` in those args miss evaluations. Use `eval_args()`, which makes the function unavailable when any arg is. Only functions that exist to handle unavailable values, such as `AVAILABLE` and `DEFAULT`, catch these errors.

## Master / Slave Architecture

A *master* qToggleServer device can proxy one or more *slave* qToggle devices over HTTP.

**`Slave`** (`slaves/devices.py`) — represents a remote device. Key fields:
- `_scheme`, `_host`, `_port`, `_path` — HTTP endpoint
- `_poll_interval` — seconds between polling cycles (0 = use listen mode only)
- `_listen_enabled` — whether to open a persistent listen session to receive push events
- `_provisioning_attrs` — attribute names changed while the slave was offline, to be pushed when it comes back online

**Sync modes:** A slave stays in sync via two complementary mechanisms that can be combined:
1. **Polling** — master periodically GETs the slave's ports and device attrs.
2. **Listen** — master holds an open HTTP request; the slave pushes events (value changes, attribute changes) as they happen.

**Discovery** (`slaves/discover/`) — enabled when a WiFi AP interface is available (`discover.is_enabled()`). The master acts as a WiFi AP; unconfigured slave devices connect to it. The master probes the DHCP client list, connects to each new IP, reads device attributes, and stores the result as a `DiscoveredDevice`. The UI then lets the user confirm and add the device as a slave.

**`SlavePort`** (`slaves/ports.py`) — subclass of `BasePort` that proxies a remote port. Its `read_value()` / `write_value()` forward over HTTP to the slave via the `Slave._parallel_api_caller` (throttled to `_MAX_PARALLEL_API_CALLS = 2` concurrent calls). Slave port IDs are prefixed with the slave name: `slave_name.port_id`.

**Provisioning** — when a slave reconnects after being offline, the master replays any attribute changes or webhook/reverse-API configuration that were queued in `_provisioning_attrs`, `_provisioning_webhooks`, `_provisioning_reverse`.

## API Handler Conventions

The web layer is Tornado. Handlers live in `qtoggleserver/web/handlers.py`; business logic lives in `qtoggleserver/core/api/funcs/` (and per-subsystem `api/funcs/` files).

**Defining an API function:**
```python
from qtoggleserver.core import api as core_api


@core_api.api_call(core_api.ACCESS_LEVEL_ADMIN)  # or NORMAL / VIEWONLY / NONE
async def get_something(request: core_api.APIRequest) -> dict:
    ...
    return {"key": "value"}
```

- The decorator enforces the minimum access level; raises `APIError(401, "authentication-required")` or `APIError(403, "forbidden")` automatically.
- The function receives an `APIRequest` wrapping the Tornado handler. Useful properties: `request.access_level`, `request.username`, `request.query` (dict), `request.body` (bytes), `request.headers`.
- Return value is JSON-serialised and sent as the response body.
- Raise `core_api.APIError(status, "error-code", **extra_params)` to return an error. The `error-code` and any extra kwargs become the JSON response.
- Raise `core_api.APIAccepted(response)` to return HTTP 202 with an optional body.

**Registering a handler** — add a Tornado `URLSpec` entry in `web/server.py` and wire it to a `web/handlers.py` class that calls `self.call_api_func(func_module.func_name)`.

**Access levels:** `ACCESS_LEVEL_NONE=0`, `ACCESS_LEVEL_VIEWONLY=10`, `ACCESS_LEVEL_NORMAL=20`, `ACCESS_LEVEL_ADMIN=30`.

**Input validation** — use `core_api_schema.validate(data, json_schema, ...)` (wraps `jsonschema`). Pass `unexpected_field_code` to customise the error code for unrecognised fields.

## Frontend

The server serves two UIs. `/` redirects to the new one at `/ui/`. The old one stays at `/frontend/` for now. Old PWA installs keep opening it.

### Old frontend

It lives at `qtoggleserver/frontend/` and is a single-page app built with vanilla ES2018 modules, webpack 4 and LESS. QUI serves it. If it is not built, the server logs a warning and serves only the API and `/ui/`.

**UI framework** — [`@qtoggle/qui`](https://github.com/qtoggle/qui) (QUI). Imported via the `$qui/` path alias. The webpack config delegates to `qui/webpack/webpack-common.js`. Set the `QUI_PATH` env var to use a local checkout instead of the npm package.

**Path aliases:**
- `$qui/` → QUI framework (`node_modules/@qtoggle/qui/js/`)
- `$app/` → the app's own `js/` directory
- `$node/` → `node_modules/`

**Directory layout (`js/`):**
- `api/` — thin wrappers around every HTTP endpoint. `base.js` handles request signing, time-skew, and error normalisation into `APIError`.
- `cache.js` — loads and caches device attributes and the port list.
- `events.js` — subscribes to the server notifications (listen) stream and dispatches events to listeners.
- `auth.js` — manages the current access level.
- `dashboard/`, `ports/`, `devices/`, `peripherals/`, `settings/`, `login/` — one QUI *section* per area of the UI.
- `common/` — shared form mixins and page components (backup/restore, firmware update, reboot, etc.).
- `widgets/` — reusable QUI widgets specific to this app.

**Conventions:**
- 4-space indent, single quotes, no semicolons, 120-char line limit (ESLint, `eslint.config.mjs`).
- Sections are registered with `Sections.register(SectionClass)` in `index.js`. Each section class is a QUI `Section` subclass in its own subdirectory.
- Server-side frontend events (`DashboardUpdateEvent`, etc.) are defined in `qtoggleserver/frontend/events.py`.

### New UI

The UI lives in `qtoggleserver/frontend/ui/`. It is a Vue 3 + TypeScript single-page app, built with Vite, styled with Nuxt UI and Tailwind, and managed with Pinia and Vue Router. The server serves the build at `/ui/`.

**Server side** (`qtoggleserver/frontend/`):
- `web.py` — serves `ui/dist/`, injects the server config and `<base href>` into `index.html`, and honors `X-Forwarded-Path`.
- `api/funcs.py` — frontend API calls, used by both UIs: dashboard panels, prefs and settings. Prefs are per user. Settings are shared: anyone who can view reads them, only admins write them. Use settings for what every user should see, such as port group names.
- `events.py` — frontend events (`DashboardUpdateEvent`, `FrontendSettingsUpdateEvent`).
- `references.py` — replaces the ids of renamed ports in the dashboard, the port group names and the prefs. Whatever new data keeps port ids belongs there, too.

**Layout (`ui/src/`):**
- `api/` — HTTP client, request signing, endpoints and types.
- `stores/` — Pinia stores (session, connection, data).
- `sync/` — loads data and keeps it fresh from the listen stream.
- `pages/` — one component per route; `router/` holds the routes.
- `components/` — shared and per-area components (`dashboard/`, `ports/`, `devices/`, `peripherals/`, `event-handlers/`, `driver-profiles/`, `settings/`, `attrdefs/`). `drivers/` has the list and the forms that peripherals, event handlers and profiles share. The pages of profiles are the same for all kinds, which `driver-profiles/driver-profiles.ts` lists. The forms of instances get the profiles along with their drivers (`useInstanceDrivers()`), and `paramsDef()` marks the params that a profile gives as `inherited`.
- `dashboard/`, `ports/`, `devices/`, `drivers/`, `peripherals/`, `event-handlers/`, `driver-profiles/`, `attrdefs/`, `notifications/` — non-visual logic for each area.
- `utils/` — small helpers. `e2e/` — Playwright tests.

**Conventions:**
- 4-space indent, single quotes, no semicolons, 120-char line limit (ESLint, `eslint.config.ts`).
- Unit tests sit next to the code as `*.test.ts` (Vitest). End-to-end tests are in `e2e/` and run against real servers; import `test` from `e2e/fixtures.ts`, which gives each worker its own server and slave, already logged in.
- Keep the dashboard and prefs JSON formats compatible. `e2e/round-trip.spec.ts` guards this.

**UI rules:**
- Labels use title case: buttons, menu items, page and dialog titles, field labels, headings, tabs, options ("Add Widget", "Fit the Whole Panel"). Small words (a, an, the, and, or, of, to, in, on, at, by, for, as, via) stay lowercase unless first or last. Full sentences keep sentence case: descriptions, help, errors, toasts, questions, tooltips. Values and fragments set into other text stay lowercase ("5 minutes", "good", "up to date").
- Page actions go in the top bar through `usePageActions()`: the main one as a button, the rest in the ⋮ menu, destructive ones last. Phones keep only the first button, and only when its icon is clear without the label (`clearIcon`, such as + for Add), so put the most used action first. Icon-only buttons use `TipButton`, which shows the label on hover and on touch and hold; such a tip is the button's label, so it stays in title case. Form Apply/Discard stay in the sticky bottom bar.
- List search rows use `ListToolbar`, which sticks under the top bar.
- Tables of a list use `SortHeader` and `LinkRow`. A list that also shows as cards has a `ViewButton`; its choice is kept per browser, in `client-settings.ts`, and phones always get cards.
- Page forms group fields with `FormSection`. Dialogs and side panels use `FormGroup`.
- Dialog titles have no icon. Only `ConfirmDialog` shows one, for severity.
- Requests the UI sends on its own, such as polls and reloads, run as background work: poll with `useBackgroundPoll()`, or wrap the call in `inBackground()`. The sync icon in the top bar is only for what the user waits for.
- Pages set their top bar path with `usePageCrumbs()`. Phones show it as a small line above the name of the page. A component inside a page may call it too, to add to the page's path; when the component goes, the page's own path shows again. `usePageActions()` works the same way.
- Port lists group ports by the dots in their ids (`ports/groups.ts`). The open group is in the URL as `?group=<prefix>`. Group names are saved in the shared settings, under `port_groups.<prefix>.display_name`.
- Icons come from Bootstrap Icons (`i-bi-*`), the only icon set installed. Below 16 px, use filled icons: thin outlines blur.
- Show durations with `formatSpan()` (`src/utils/format.ts`): "3 days 4 h", "4 h 12 min", "12 min", "5 s". Don't write new duration text by hand. Fixed choice labels, such as "1 week", stay as they are.
