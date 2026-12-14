import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {effectScope, nextTick, ref} from 'vue'

import {useTrickle} from '@/utils/trickle'

describe('useTrickle', () => {
    beforeEach(() => vi.useFakeTimers())
    afterEach(() => vi.useRealTimers())

    it('creeps up while active without filling, then fills and hides', async () => {
        const active = ref(false)
        const scope = effectScope()
        const value = scope.run(() => useTrickle(active))!
        expect(value.value).toBeNull()

        active.value = true
        await nextTick()
        expect(value.value).toBe(10)
        vi.advanceTimersByTime(1000)
        const early = value.value!
        expect(early).toBeGreaterThan(10)
        vi.advanceTimersByTime(60000)
        expect(value.value).toBeGreaterThan(early)
        expect(value.value).toBeLessThan(90)

        active.value = false
        await nextTick()
        expect(value.value).toBe(100)
        vi.advanceTimersByTime(400)
        expect(value.value).toBeNull()
        scope.stop()
    })

    it('starts over when active again while fading', async () => {
        const active = ref(true)
        const scope = effectScope()
        const value = scope.run(() => useTrickle(active))!
        active.value = false
        await nextTick()
        active.value = true
        await nextTick()
        vi.advanceTimersByTime(400)
        expect(value.value).toBeGreaterThan(10)
        expect(value.value).toBeLessThan(90)
        scope.stop()
    })
})
