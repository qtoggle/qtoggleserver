import {createPinia, setActivePinia} from 'pinia'
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {createApp, nextTick} from 'vue'

import {AccessLevel} from '@/api/access'
import {patchPortValue} from '@/api/endpoints'
import {APIError} from '@/api/errors'
import type {Port} from '@/api/types'
import {useConnectionStore} from '@/stores/connection'
import {useDataStore} from '@/stores/data'
import {useSessionStore} from '@/stores/session'
import {isExpectedEvent, matchExpectedEvent} from '@/sync/expected'

import type {WidgetContext} from './use-widget'
import {useWidget} from './use-widget'

vi.mock('@/api/endpoints', () => ({patchPortValue: vi.fn(async () => {}), patchPortSequence: vi.fn(async () => {})}))
const toastAdd = vi.fn()
// Where Nuxt UI's auto-import resolves `useToast`.
vi.mock('@nuxt/ui/runtime/composables/useToast.js', () => ({useToast: () => ({add: toastAdd})}))

function port(id: string, extra: Partial<Port> = {}): Port {
    return {id, type: 'number', display_name: '', writable: true, enabled: true, value: 1, ...extra}
}

/** Run `useWidget` inside a component setup, as widgets do. */
function setup(requestTimeout?: number): WidgetContext {
    let ctx!: WidgetContext
    const app = createApp({
        setup() {
            ctx = useWidget(() => ({type: 'X', id: 'w', left: 0, top: 0, requestTimeout}), {
                isValid: () => !!ctx.port('a')?.enabled,
                ports: () => ['a']
            })
            return () => null
        }
    })
    app.mount(document.createElement('div'))
    return ctx
}

describe('useWidget', () => {
    beforeEach(() => {
        setActivePinia(createPinia())
        useDataStore().setLoaded({mainDevice: null, ports: [port('a')], slaves: [], peripherals: [], prefs: {},
            panels: [], settings: {}})
        useSessionStore().accessLevel = AccessLevel.Normal
        useConnectionStore().setStatus('connected')
    })

    afterEach(() => {
        vi.clearAllMocks()
    })

    it('writes rounded values with the request timeout, expecting the value-change', async () => {
        const w = setup(3)
        await w.write('a', 2.1234567891)
        expect(patchPortValue).toHaveBeenCalledWith('a', 2.123457, 3)

        const event = {type: 'value-change' as const, params: {id: 'a', value: 2.123457}}
        matchExpectedEvent(event)
        expect(isExpectedEvent(event)).toBe(true)
    })

    it('uses the default timeout and expects nothing for an unchanged value', async () => {
        const w = setup()
        await w.write('a', 1)
        expect(patchPortValue).toHaveBeenCalledWith('a', 1, 10)
        const event = {type: 'value-change' as const, params: {id: 'a', value: 1}}
        matchExpectedEvent(event)
        expect(isExpectedEvent(event)).toBe(false)
    })

    it('shows progress, then the error, until a fresh value arrives', async () => {
        const w = setup()
        let fail!: (e: Error) => void
        vi.mocked(patchPortValue).mockImplementationOnce(() => new Promise((_, reject) => {
            fail = reject
        }))
        const result = w.write('a', 5)
        expect(w.state.value).toBe('progress')
        fail(new APIError('busy', 503, 'Device is busy.'))
        expect(await result).toBe(false)
        expect(w.state.value).toBe('error')
        expect(w.errorMessage.value).toBe('Device is busy.')
        expect(toastAdd).toHaveBeenCalledWith({title: 'Device is busy.', color: 'error'})

        useDataStore().applyEvent({type: 'value-change', params: {id: 'a', value: 4}})
        await nextTick()
        expect(w.state.value).toBe('normal')
    })

    it('is only interactive with normal access, while connected and valid', async () => {
        const w = setup()
        expect(w.interactive.value).toBe(true)
        useSessionStore().accessLevel = AccessLevel.ViewOnly
        expect(w.interactive.value).toBe(false)
        useSessionStore().accessLevel = AccessLevel.Admin
        useConnectionStore().setStatus('disconnected')
        expect(w.interactive.value).toBe(false)
        useConnectionStore().setStatus('connected')
        useDataStore().applyEvent({type: 'port-update', params: port('a', {enabled: false})})
        expect(w.state.value).toBe('invalid')
        expect(w.interactive.value).toBe(false)
    })
})
