import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {effectScope} from 'vue'

import * as client from '@/api/client'

import {useBackgroundPoll} from './background-poll'

describe('useBackgroundPoll', () => {
    beforeEach(() => vi.useFakeTimers())
    afterEach(() => {
        vi.useRealTimers()
        vi.restoreAllMocks()
    })

    it('polls as background work, one call at a time, dropping failures', async () => {
        const background = vi.spyOn(client, 'inBackground')
        let finish = (): void => {}
        const poll = vi.fn(() => new Promise<void>((resolve) => {
            finish = resolve
        }))
        const scope = effectScope()
        scope.run(() => useBackgroundPoll(poll, 1000))

        await vi.advanceTimersByTimeAsync(1000)
        expect(poll).toHaveBeenCalledTimes(1)
        expect(background).toHaveBeenCalledTimes(1)
        // Still running: the next tick skips.
        await vi.advanceTimersByTimeAsync(1000)
        expect(poll).toHaveBeenCalledTimes(1)
        finish()
        await vi.advanceTimersByTimeAsync(1000)
        expect(poll).toHaveBeenCalledTimes(2)

        poll.mockRejectedValueOnce(new Error('down'))
        finish()
        await vi.advanceTimersByTimeAsync(1000)
        await vi.advanceTimersByTimeAsync(1000)
        expect(poll).toHaveBeenCalledTimes(4)
        scope.stop()
    })

    it('skips while told to', async () => {
        const poll = vi.fn(async () => {})
        let skip = true
        const scope = effectScope()
        scope.run(() => useBackgroundPoll(poll, 1000, () => skip))
        await vi.advanceTimersByTimeAsync(3000)
        expect(poll).not.toHaveBeenCalled()
        skip = false
        await vi.advanceTimersByTimeAsync(1000)
        expect(poll).toHaveBeenCalledTimes(1)
        scope.stop()
    })
})
