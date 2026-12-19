import asyncio

from qtoggleserver.utils.debounced import Debounced


class TestDebounced:
    async def test_burst_makes_one_call(self, mocker):
        func = mocker.AsyncMock()
        debounced = Debounced(func, args_reducer=lambda a, b: a + b)

        for i in range(3):
            debounced.call(i)
        await asyncio.sleep(0.01)

        func.assert_called_once_with(0, 1, 2)

    async def test_call_during_run_starts_new_round(self):
        calls = []
        started = asyncio.Event()
        release = asyncio.Event()

        async def func(*args) -> None:
            calls.append(args)
            started.set()
            await release.wait()

        debounced = Debounced(func)
        debounced.call(1)
        await started.wait()
        debounced.call(2)
        release.set()
        await asyncio.sleep(0.01)

        assert calls == [((1,),), ((2,),)]

    async def test_kwargs_do_not_pile_up_across_rounds(self, mocker):
        func = mocker.AsyncMock()
        debounced = Debounced(func, kwargs={"base": 0}, args_reducer=lambda a, b: a, kwargs_reducer=lambda a, b: a | b)

        debounced.call(first=1)
        await asyncio.sleep(0.01)
        debounced.call(second=2)
        await asyncio.sleep(0.01)

        assert func.call_args_list == [mocker.call(base=0, first=1), mocker.call(base=0, second=2)]

    async def test_stop_drops_pending_call(self, mocker):
        func = mocker.AsyncMock()
        debounced = Debounced(func, delay=0.05)

        debounced.call()
        await debounced.stop()
        await asyncio.sleep(0.1)

        func.assert_not_called()

    async def test_stop_cancels_running_call(self):
        started = asyncio.Event()
        finished = False

        async def func(*args) -> None:
            nonlocal finished
            started.set()
            await asyncio.sleep(1)
            finished = True

        debounced = Debounced(func)
        debounced.call()
        await started.wait()
        await debounced.stop()

        assert not finished

    async def test_stop_from_within_func(self):
        done = False

        async def func(*args) -> None:
            nonlocal done
            await debounced.stop()
            done = True

        debounced = Debounced(func)
        debounced.call()
        await asyncio.sleep(0.01)

        assert done
