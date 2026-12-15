import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {effectScope, nextTick, ref} from 'vue'
import type {Ref} from 'vue'

import {useTrickle} from '@/utils/trickle'

function setup(initial = false): {active: Ref<boolean>, value: Ref<number | null>, stop: () => void} {
    const active = ref(initial)
    const scope = effectScope()
    const value = scope.run(() => useTrickle(active))!
    return {active, value, stop: () => scope.stop()}
}

async function set(active: Ref<boolean>, on: boolean): Promise<void> {
    active.value = on
    await nextTick()
}

describe('useTrickle', () => {
    beforeEach(() => vi.useFakeTimers())
    afterEach(() => vi.useRealTimers())

    it('shows after a delay, creeps up without filling, then fills and hides', async () => {
        const {active, value, stop} = setup()
        await set(active, true)
        vi.advanceTimersByTime(399)
        expect(value.value).toBeNull()
        vi.advanceTimersByTime(1)
        expect(value.value).toBe(10)
        vi.advanceTimersByTime(1000)
        const early = value.value!
        expect(early).toBeGreaterThan(10)
        vi.advanceTimersByTime(60000)
        expect(value.value).toBeGreaterThan(early)
        expect(value.value).toBeLessThan(90)

        await set(active, false)
        expect(value.value).toBe(100)
        vi.advanceTimersByTime(400)
        expect(value.value).toBeNull()
        stop()
    })

    it('never shows for activity shorter than the delay', async () => {
        const {active, value, stop} = setup()
        await set(active, true)
        vi.advanceTimersByTime(300)
        await set(active, false)
        vi.advanceTimersByTime(1000)
        expect(value.value).toBeNull()
        stop()
    })

    it('drops a fading line when activity starts again, and hides even if it ends soon', async () => {
        const {active, value, stop} = setup(true)
        vi.advanceTimersByTime(400)
        await set(active, false)
        expect(value.value).toBe(100)
        await set(active, true)
        expect(value.value).toBeNull()
        await set(active, false)
        vi.advanceTimersByTime(1000)
        expect(value.value).toBeNull()
        stop()
    })
})
