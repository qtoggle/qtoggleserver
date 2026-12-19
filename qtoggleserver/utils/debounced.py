import asyncio
import inspect
import logging

from collections.abc import Callable
from functools import reduce


__all__ = ["Debounced"]

logger = logging.getLogger(__name__)


class Debounced:
    """
    Utility to debounce calls to a function.

    Debounced calls are queued and after a specified delay, the queued arguments are reduced using a reducer function
    and the target function is called with the reduced arguments.

    Given `args` and `kwargs` will be used as the initial arguments for the function call.
    """

    def __init__(
        self,
        func: Callable,
        args: tuple | None = None,
        kwargs: dict | None = None,
        args_reducer: Callable | None = None,
        kwargs_reducer: Callable | None = None,
        delay: float = 0,
    ) -> None:
        self._func: Callable = func
        self._args_reducer: Callable | None = args_reducer
        self._kwargs_reducer: Callable | None = kwargs_reducer
        self._args: tuple = args or ()
        self._kwargs: dict = kwargs or {}
        self._queue: list[tuple] = []
        self._delay: float = delay
        self._scheduled: bool = False
        self._tasks: set[asyncio.Task] = set()

    def call(self, *args, **kwargs) -> None:
        # Push call details to queue
        self._queue.append((args, kwargs))
        if not self._scheduled:
            self._scheduled = True
            task = asyncio.create_task(self._run())
            self._tasks.add(task)
            task.add_done_callback(self._tasks.discard)

    async def _run(self) -> None:
        await asyncio.sleep(self._delay)

        # Calls made while the function runs must start a new round, not join this finished one
        queue = self._queue
        self._queue = []
        self._scheduled = False

        args = list(self._args)
        if self._args_reducer:
            args += reduce(self._args_reducer, (q[0] for q in queue))
        else:
            args += (q[0] for q in queue)

        kwargs = dict(self._kwargs)
        if self._kwargs_reducer:
            kwargs |= reduce(self._kwargs_reducer, (q[1] for q in queue))

        try:
            if inspect.iscoroutinefunction(self._func):
                await self._func(*args, **kwargs)
            else:
                self._func(*args, **kwargs)
        except Exception:
            logger.exception("error while executing debounced function: %s", self._func)

    async def stop(self) -> None:
        # The function itself may stop us, and a task can't wait for itself
        tasks = [t for t in self._tasks if t is not asyncio.current_task()]
        for task in tasks:
            task.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)

        self._queue.clear()
        self._scheduled = False
