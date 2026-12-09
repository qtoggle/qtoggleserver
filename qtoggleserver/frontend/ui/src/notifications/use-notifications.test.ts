import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {ref} from 'vue'

import type {Port, ServerEvent, SlaveDevice} from '@/api/types'

import {useEventToasts} from './use-notifications'

interface FakeToast {
    id: string
    title: string
    open: boolean
    duration?: number
}

const toasts = ref<FakeToast[]>([])
let nextId = 0
const toastRemove = (id: string): void => {
    toasts.value = toasts.value.filter(t => t.id !== id)
}
const toastAdd = vi.fn((toast: Partial<FakeToast>) => {
    const existing = toasts.value.find(t => t.id === toast.id)
    if (existing) {
        Object.assign(existing, toast)
        return existing
    }
    const added = {id: String(++nextId), open: true, title: '', ...toast}
    toasts.value.push(added)
    return added
})
// Where Nuxt UI's auto-import resolves `useToast`.
vi.mock('@nuxt/ui/runtime/composables/useToast.js', () => ({
    useToast: () => ({add: toastAdd, remove: toastRemove, toasts})
}))
vi.mock('vue-router', () => ({useRoute: () => ({name: 'ports'})}))

let subscriber: (events: ServerEvent[]) => void = () => {}
vi.mock('@/sync', () => ({
    subscribeBeforeApply: (s: typeof subscriber) => {
        subscriber = s
        return () => {}
    }
}))

function port(id: string): Port {
    return {id, type: 'boolean', display_name: '', writable: true, enabled: true, online: true, value: false}
}

const hub = {name: 'hub', enabled: true, online: true, listen_enabled: true, poll_interval: 0, attrs: {}} as
    unknown as SlaveDevice
const data = {
    ports: {} as Record<string, Port>,
    slaves: {hub} as Record<string, SlaveDevice>,
    peripherals: {}
}
vi.mock('@/stores/data', () => ({useDataStore: () => data}))

function remove(...ids: string[]): void {
    subscriber(ids.map(id => ({type: 'port-remove', params: {id}}) as ServerEvent))
}

describe('useEventToasts', () => {
    beforeEach(() => {
        toasts.value = []
        toastAdd.mockClear()
        data.ports = Object.fromEntries(['hub.a', 'hub.b', 'hub.c', 'hub.d'].map(id => [id, port(id)]))
        useEventToasts()
        vi.useFakeTimers()
    })

    afterEach(() => {
        vi.useRealTimers()
    })

    it('adds the ports of later batches to the open toast', () => {
        remove('hub.a', 'hub.b')
        remove('hub.c')
        remove('hub.d')
        expect(toasts.value.map(t => t.title)).toEqual(['4 ports have been removed.'])
    })

    it('restarts the timer of the open toast each time it grows', () => {
        remove('hub.a')
        remove('hub.b')
        vi.advanceTimersByTime(4000)
        remove('hub.c')
        vi.advanceTimersByTime(4000)
        expect(toasts.value.map(t => t.title)).toEqual(['3 ports have been removed.'])
        vi.advanceTimersByTime(1000)
        expect(toasts.value).toEqual([])
    })

    it('starts a new toast once the old one has closed', () => {
        remove('hub.a', 'hub.b')
        toasts.value[0]!.open = false
        remove('hub.c')
        expect(toasts.value.map(t => t.title)).toEqual(['2 ports have been removed.', 'Port hub.c has been removed.'])
    })
})
