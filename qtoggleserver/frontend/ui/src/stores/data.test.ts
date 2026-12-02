import {createPinia, setActivePinia} from 'pinia'
import {beforeEach, describe, expect, it} from 'vitest'

import type {Port} from '@/api/types'

import {useDataStore} from './data'

function makePort(id: string, extra: Partial<Port> = {}): Port {
    return {id, type: 'boolean', display_name: '', writable: true, enabled: true, value: false, ...extra}
}

describe('data store', () => {
    beforeEach(() => setActivePinia(createPinia()))

    it('keeps unchanged ports on reload, so their views do not redraw', () => {
        const store = useDataStore()
        store.setLoaded({mainDevice: null, ports: [makePort('a'), makePort('b')], slaves: [], prefs: {}})
        const portA = store.ports.a
        const portB = store.ports.b

        const ports = [makePort('a'), makePort('b', {value: true}), makePort('c')]
        store.setLoaded({mainDevice: null, ports, slaves: [], prefs: {}})
        expect(store.ports.a).toBe(portA)
        expect(store.ports.b).not.toBe(portB)
        expect(store.ports.b!.value).toBe(true)
        expect(Object.keys(store.ports)).toEqual(['a', 'b', 'c'])

        store.setLoaded({mainDevice: null, ports: [makePort('c')], slaves: [], prefs: {}})
        expect(Object.keys(store.ports)).toEqual(['c'])
    })

    it('applies events', () => {
        const store = useDataStore()
        store.setLoaded({mainDevice: null, ports: [makePort('a')], slaves: [], prefs: {}})

        store.applyEvent({type: 'value-change', params: {id: 'a', value: true}})
        expect(store.ports.a!.value).toBe(true)

        store.applyEvent({type: 'value-change', params: {id: 'unknown', value: 1}})
        expect(store.ports.unknown).toBeUndefined()

        store.applyEvent({type: 'port-add', params: makePort('b')})
        store.applyEvent({type: 'port-update', params: makePort('a', {display_name: 'A'})})
        expect(store.ports.a!.display_name).toBe('A')
        store.applyEvent({type: 'port-remove', params: {id: 'b'}})
        expect(Object.keys(store.ports)).toEqual(['a'])

        const attrs = {name: 's', display_name: '', version: '1', api_version: '1.4', flags: []}
        const slave = {
            name: 's', enabled: true, online: true, scheme: 'http', host: 'h', port: 80, path: '/', poll_interval: 0,
            listen_enabled: true, attrs
        }
        store.applyEvent({type: 'slave-device-add', params: slave})
        expect(store.slaves.s).toEqual(slave)
        store.applyEvent({type: 'slave-device-remove', params: {name: 's'}})
        expect(store.slaves).toEqual({})
    })
})
