import asyncio
import logging
import time

from collections import deque

from qtoggleserver.conf import settings
from qtoggleserver.core import events as core_events
from qtoggleserver.utils import logging as logging_utils


SESSION_EXPIRY_FACTOR = 10

logger = logging.getLogger(__name__)


class DuplicateListenError(Exception):
    """A listening request that another request for the same session has taken the place of."""


_sessions_by_id: dict[str, Session] = {}
_sessions_event_handler: SessionsEventHandler | None = None


class Session(logging_utils.LoggableMixin):
    def __init__(self, session_id: str) -> None:
        logging_utils.LoggableMixin.__init__(self, session_id, logger)

        self.id: str = session_id
        self.accessed: int = 0
        self.timeout: int = 0
        self.access_level: int = 0
        self.future: asyncio.Future | None = None
        self.queue: deque[core_events.Event] = deque()

    def reset_and_wait(self, timeout: int, access_level: int) -> asyncio.Future:
        self.debug("resetting (timeout=%s, access_level=%s)", timeout, access_level)

        if self.future:
            self.supersede()

        future = asyncio.get_running_loop().create_future()

        self.accessed = int(time.time())
        self.timeout = timeout
        self.access_level = access_level
        self.future = future

        if self.queue:
            self.debug("has queued events, responding right away")
            self.respond()

        return future

    def is_empty(self) -> bool:
        return len(self.queue) == 0

    def is_active(self) -> bool:
        return self.future is not None

    def respond(self) -> None:
        events = list(self.queue)
        self.queue = deque()
        if not self.future:
            return

        self.debug("serving %d events", len(events))
        self.future.set_result(reversed(events))
        self.future = None

    def supersede(self) -> None:
        # Release a pending listening connection because another request for this session has taken its place.
        #
        # Deliberately an error rather than an empty event list: an empty list is indistinguishable from a keep-alive,
        # and a client reads that as "ask again now". Two request chains sharing one session id would then complete
        # each other's requests as fast as the network allows, which is exactly how a single duplicated chain in the
        # browser turns into tens of requests per second. An error makes such a client fall back on its reconnect
        # delay, and makes the condition visible in the logs rather than silent.
        #
        # Queued events are deliberately left alone. They belong to the request being set up next, not to this one,
        # whose client has almost certainly stopped waiting for it.
        if not self.future:
            return

        self.debug("superseded by a new listening connection")
        if not self.future.done():
            self.future.set_exception(DuplicateListenError())

        self.future = None

    def cancel(self) -> None:
        if self.future:
            self.debug("canceling future")
            if not self.future.done():
                self.future.cancel()
            self.future = None

    def push(self, event: core_events.Event) -> None:
        # Deduplicate events in a single pass, replacing the queue with a filtered copy
        filtered = deque(e for e in self.queue if not event.is_duplicate(e))
        dropped = len(self.queue) - len(filtered)
        if dropped:
            self.debug("dropped %d duplicate event(s) %s", dropped, event)
        self.queue = filtered

        # A client that misses events can't tell what changed, so replace them all with one that makes it reload
        if len(self.queue) >= settings.core.event_queue_size:
            # Debug, not warning: queues of sessions that are no longer active often fill up
            self.debug("queue full, replacing %d events with a full-update", len(self.queue))
            self.queue = deque([core_events.FullUpdate()])

        self.queue.appendleft(event)

    def __str__(self) -> str:
        return f"session {self.id}"


class SessionsEventHandler(core_events.Handler):
    _id = "sessions"

    FIRE_AND_FORGET = False

    def __init__(self, sessions_by_id: dict[str, Session]) -> None:
        self._sessions_by_id: dict[str, Session] = sessions_by_id

        super().__init__()

    async def handle_event(self, event: core_events.Event) -> None:
        for session in self._sessions_by_id.values():
            if session.access_level < event.REQUIRED_ACCESS:
                continue

            session.push(event)


def get(session_id: str) -> Session:
    session = _sessions_by_id.get(session_id)
    if not session:
        session = Session(session_id)
        _sessions_by_id[session_id] = session
        session.debug("created")

    return session


def update() -> None:
    now = time.time()
    for session_id, session in list(_sessions_by_id.items()):
        if not session.is_empty() and session.is_active():
            session.respond()
            continue

        if now - session.accessed > session.timeout and session.is_active():
            session.debug("keep-alive")
            session.respond()
        elif now - session.accessed > session.timeout * SESSION_EXPIRY_FACTOR and not session.is_active():
            session.debug("expired")
            _sessions_by_id.pop(session_id)


async def init() -> None:
    global _sessions_event_handler

    _sessions_event_handler = SessionsEventHandler(_sessions_by_id)
    core_events.register_handler(_sessions_event_handler)


async def cleanup() -> None:
    pass
