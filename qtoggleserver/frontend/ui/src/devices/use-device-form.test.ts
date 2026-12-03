import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {createApp, nextTick, ref} from 'vue'

import {trackOccurrence} from './wait'
import {useConfirmation, useDeviceWaiting} from './use-device-form'

/** Run a composable inside a component, as `onUnmounted` needs one. */
function inSetup<T>(setup: () => T): T {
    let result!: T
    createApp({setup() {
        result = setup()
        return () => null
    }}).mount(document.createElement('div'))

    return result
}

describe('useConfirmation', () => {
    it('resolves with the answer and closes', async () => {
        const c = inSetup(useConfirmation)
        const answer = c.confirm('Sure?')
        expect(c.pending.value?.question).toBe('Sure?')
        c.answer(true)
        await expect(answer).resolves.toBe(true)
        expect(c.pending.value).toBeNull()
    })
})

describe('useDeviceWaiting', () => {
    beforeEach(() => {
        vi.useFakeTimers()
    })

    afterEach(() => {
        vi.useRealTimers()
    })

    it('waits for the device to go offline and come back', async () => {
        const online = ref(true)
        const w = inSetup(useDeviceWaiting)
        const offline = trackOccurrence(() => !online.value)
        const done = w.waitReconnect(offline, () => online.value)
        expect(w.progress.value).toBeTruthy()
        online.value = false
        await nextTick()
        online.value = true
        await done
        expect(w.progress.value).toBeNull()
        expect(w.errorMessage.value).toBeNull()
    })

    it('reports a device that never goes offline', async () => {
        const w = inSetup(useDeviceWaiting)
        const done = w.waitReconnect(trackOccurrence(() => false), () => true)
        await vi.advanceTimersByTimeAsync(21000)
        await done
        expect(w.errorMessage.value).toBe('Timeout waiting for device to reconnect.')
    })

    it('stops waiting without an error when asked', async () => {
        const w = inSetup(useDeviceWaiting)
        const done = w.waitReconnect(trackOccurrence(() => false), () => true)
        w.stop()
        await done
        expect(w.errorMessage.value).toBeNull()
        expect(w.progress.value).toBeNull()
    })
})
