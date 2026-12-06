import {describe, expect, it} from 'vitest'

import type {Port} from '@/api/types'

import {activeFilterCount, filterPorts} from './filters'

function port(id: string, extra: Partial<Port> = {}): Port {
    return {id, type: 'boolean', display_name: '', writable: false, enabled: true, value: null, ...extra}
}

const PORTS = [
    port('on', {online: true, writable: true}),
    port('unknown'),
    port('off', {online: false, type: 'number'}),
    port('disabled-off', {enabled: false, online: false}),
    port('disabled-virtual', {enabled: false, virtual: true})
]

function ids(values: Record<string, string>): string[] {
    return filterPorts(PORTS, values).map(p => p.id)
}

describe('filterPorts', () => {
    it('keeps everything by default, also for unknown values', () => {
        expect(ids({})).toHaveLength(5)
        expect(ids({type: 'nonsense', online: 'all'})).toHaveLength(5)
    })

    it('treats a missing online state as online, and ignores it for disabled ports', () => {
        expect(ids({online: 'online'})).toEqual(['on', 'unknown'])
        expect(ids({online: 'offline'})).toEqual(['off'])
    })

    it('filters by enabled state, type, writable and virtual', () => {
        expect(ids({enabled: 'disabled'})).toEqual(['disabled-off', 'disabled-virtual'])
        expect(ids({type: 'number'})).toEqual(['off'])
        expect(ids({writable: 'writable'})).toEqual(['on'])
        expect(ids({writable: 'read-only'})).toHaveLength(4)
        expect(ids({virtual: 'virtual'})).toEqual(['disabled-virtual'])
        expect(ids({virtual: 'real'})).toHaveLength(4)
    })

    it('combines filters', () => {
        expect(ids({online: 'online', writable: 'writable'})).toEqual(['on'])
    })
})

describe('activeFilterCount', () => {
    it('counts filters off their default only', () => {
        expect(activeFilterCount({})).toBe(0)
        expect(activeFilterCount({type: 'all', online: 'bogus'})).toBe(0)
        expect(activeFilterCount({type: 'number', virtual: 'real', online: 'all'})).toBe(2)
    })
})
