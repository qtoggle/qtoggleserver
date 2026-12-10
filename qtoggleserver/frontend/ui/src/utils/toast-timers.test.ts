import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {nextTick, ref} from 'vue'

import {TOAST_DURATION, useToastTimers} from './toast-timers'

interface FakeToast {
    id: string
    duration?: number
}

const toasts = ref<FakeToast[]>([])
const remove = (id: string): void => {
    toasts.value = toasts.value.filter(t => t.id !== id)
}
// Where Nuxt UI's auto-import resolves `useToast`.
vi.mock('@nuxt/ui/runtime/composables/useToast.js', () => ({useToast: () => ({toasts, remove})}))

describe('useToastTimers', () => {
    beforeEach(() => {
        vi.useFakeTimers()
        toasts.value = []
        useToastTimers()
    })

    afterEach(() => {
        vi.useRealTimers()
    })

    it('closes toasts without a duration after the default time', async () => {
        toasts.value = [{id: 'a'}]
        await nextTick()
        vi.advanceTimersByTime(TOAST_DURATION - 1)
        expect(toasts.value.map(t => t.id)).toEqual(['a'])
        vi.advanceTimersByTime(1)
        expect(toasts.value).toEqual([])
    })

    it('keeps toasts that ask to stay', async () => {
        toasts.value = [{id: 'a', duration: 0}]
        await nextTick()
        vi.advanceTimersByTime(TOAST_DURATION * 2)
        expect(toasts.value.map(t => t.id)).toEqual(['a'])
    })
})
