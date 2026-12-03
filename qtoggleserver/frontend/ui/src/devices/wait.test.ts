import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {nextTick, ref} from 'vue'

import {trackOccurrence, waitUntil, WaitCancelledError, WaitTimeoutError} from './wait'

beforeEach(() => {
    vi.useFakeTimers()
})

afterEach(() => {
    vi.useRealTimers()
})

describe('waitUntil', () => {
    it('resolves at once when the condition holds already', async () => {
        await expect(waitUntil(() => true, 1000).promise).resolves.toBeUndefined()
    })

    it('resolves when the condition starts to hold', async () => {
        const online = ref(false)
        const waiting = waitUntil(() => online.value, 1000)
        online.value = true
        await nextTick()
        await expect(waiting.promise).resolves.toBeUndefined()
    })

    it('rejects when time runs out', async () => {
        const waiting = waitUntil(() => false, 1000)
        const result = expect(waiting.promise).rejects.toBeInstanceOf(WaitTimeoutError)
        vi.advanceTimersByTime(1000)
        await result
    })

    it('rejects when cancelled, and then ignores the timeout', async () => {
        const waiting = waitUntil(() => false, 1000)
        waiting.cancel()
        await expect(waiting.promise).rejects.toBeInstanceOf(WaitCancelledError)
        vi.advanceTimersByTime(2000)
    })
})

describe('trackOccurrence', () => {
    it('stays on once the condition has held, even briefly', () => {
        const offline = ref(false)
        const tracker = trackOccurrence(() => offline.value)
        expect(tracker.seen.value).toBe(false)
        offline.value = true
        offline.value = false
        expect(tracker.seen.value).toBe(true)
        tracker.stop()
    })
})
