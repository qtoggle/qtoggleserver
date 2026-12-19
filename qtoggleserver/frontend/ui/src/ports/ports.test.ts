import {describe, expect, it} from 'vitest'

import type {DeviceAttrs, Peripheral, Port, SlaveDevice} from '@/api/types'

import {
    canAddVirtualPort, devicePorts, formatPortValue, localId, portCountText, portCounts, portEntry, portPath, portSlave,
    portStatus, sortEntries
} from './ports'

function port(id: string, extra: Partial<Port> = {}): Port {
    return {id, type: 'boolean', display_name: '', writable: false, enabled: true, value: null, ...extra}
}

function slave(name: string, extra: Partial<SlaveDevice> = {}): SlaveDevice {
    return {name, enabled: true, online: true, poll_interval: 10, listen_enabled: false,
        attrs: {name, virtual_ports: 2}, ...extra} as SlaveDevice
}

const SLAVES = {s1: slave('s1')}
const PORTS = [port('a'), port('s1.a'), port('s1.b'), port('unknown.c'), port('b.')]

describe('device ports', () => {
    it('finds the slave by the name before the first dot', () => {
        expect(portSlave('s1.x.y', SLAVES)?.name).toBe('s1')
        expect(portSlave('unknown.c', SLAVES)).toBeNull()
        expect(portSlave('a', SLAVES)).toBeNull()
    })

    it('splits ports between the main device and the slave', () => {
        expect(devicePorts(PORTS, SLAVES, null).map(p => p.id)).toEqual(['a', 'unknown.c', 'b.'])
        expect(devicePorts(PORTS, SLAVES, SLAVES.s1).map(p => p.id)).toEqual(['s1.a', 's1.b'])
    })

    it('drops the slave prefix', () => {
        expect(localId('s1.a.b', SLAVES.s1)).toBe('a.b')
        expect(localId('a', null)).toBe('a')
    })
})

describe('portPath', () => {
    it('goes through the port\'s own device', () => {
        expect(portPath('a b', SLAVES, 'main')).toBe('/ports/main/a%20b')
        expect(portPath('s1.a', SLAVES, 'main')).toBe('/ports/s1/a')
        expect(portPath('unknown.c', SLAVES, 'main')).toBe('/ports/main/unknown.c')
    })
})

describe('portStatus', () => {
    it('follows the enabled and online state', () => {
        expect(portStatus(port('a', {enabled: false, online: false}), null)).toBe('disabled')
        expect(portStatus(port('a'), null)).toBe('online')
        expect(portStatus(port('a', {online: false}), null)).toBe('offline')
        expect(portStatus(port('a', {online: false}), slave('s1', {poll_interval: 0}))).toBe('permanently-offline')
        expect(portStatus(port('a', {online: false}), slave('s1'))).toBe('offline')
    })
})

describe('portEntry', () => {
    it('shows the display name with the local id below it', () => {
        expect(portEntry(port('s1.a', {display_name: 'Lamp'}), SLAVES.s1))
            .toMatchObject({label: 'Lamp', subLabel: 'a', id: 's1.a'})
        expect(portEntry(port('s1.a'), SLAVES.s1)).toMatchObject({label: 'a', subLabel: null})
    })

    it('reports the writable and virtual flags as booleans', () => {
        expect(portEntry(port('a', {writable: true}), null)).toMatchObject({writable: true, virtual: false})
    })

    it('names the peripheral by its display name, or its id without one', () => {
        expect(portEntry(port('a'), null, {id: 'p1', display_name: 'Lamp'} as Peripheral))
            .toMatchObject({peripheralId: 'p1', peripheralLabel: 'Lamp'})
        expect(portEntry(port('a'), null, {id: 'p1', display_name: ''} as Peripheral))
            .toMatchObject({peripheralId: 'p1', peripheralLabel: 'p1'})
        expect(portEntry(port('a'), null)).toMatchObject({peripheralId: null, peripheralLabel: null})
    })
})

describe('sortEntries', () => {
    it('sorts naturally by label', () => {
        const entries = ['p10', 'p2', 'P1'].map(id => portEntry(port(id), null))
        expect(sortEntries(entries).map(e => e.label)).toEqual(['P1', 'p2', 'p10'])
    })
})

describe('sortEntries by a column', () => {
    const entries = [
        portEntry(port('a', {type: 'number', value: 5}), null),
        portEntry(port('b', {value: null}), null),
        portEntry(port('c', {type: 'number', value: -2}), null),
        portEntry(port('d', {value: true, enabled: false}), null)
    ]
    const ids = (key: Parameters<typeof sortEntries>[1], desc = false): string[] =>
        sortEntries(entries, key, desc).map(e => e.label)

    it('sorts by value and keeps the ones without a value last', () => {
        expect(ids('value')).toEqual(['c', 'd', 'a', 'b'])
        expect(ids('value', true)).toEqual(['a', 'd', 'c', 'b'])
    })

    it('sorts by type, then label', () => {
        expect(ids('type')).toEqual(['b', 'd', 'a', 'c'])
        expect(ids('type', true)).toEqual(['a', 'c', 'b', 'd'])
    })

    it('sorts by status, then label', () => {
        expect(ids('status')).toEqual(['a', 'b', 'c', 'd'])
        expect(ids('status', true)).toEqual(['d', 'a', 'b', 'c'])
    })

    it('reverses the label order', () => {
        expect(ids('label', true)).toEqual(['d', 'c', 'b', 'a'])
    })
})

describe('sortEntries by peripheral', () => {
    const lamp = {id: 'lamp', display_name: 'Lamp'} as Peripheral
    const fan = {id: 'fan', display_name: 'Fan'} as Peripheral
    const entries = [
        portEntry(port('a'), null),
        portEntry(port('b'), null, lamp),
        portEntry(port('c'), null, fan),
        portEntry(port('d'), null),
        portEntry(port('e'), null, fan)
    ]
    const ids = (desc: boolean): string[] => sortEntries(entries, 'peripheral', desc).map(e => e.label)

    it('sorts by peripheral, then label, and keeps the ports without one last', () => {
        expect(ids(false)).toEqual(['c', 'e', 'b', 'a', 'd'])
        expect(ids(true)).toEqual(['b', 'c', 'e', 'a', 'd'])
    })
})

describe('formatPortValue', () => {
    it('shows booleans as On and Off', () => {
        expect(formatPortValue({type: 'boolean', value: true})).toBe('On')
        expect(formatPortValue({type: 'boolean', value: false})).toBe('Off')
    })

    it('shows numbers with their unit, rounded', () => {
        expect(formatPortValue({type: 'number', value: 21.5, unit: '°C'})).toBe('21.5 °C')
        expect(formatPortValue({type: 'number', value: 0.1 + 0.2})).toBe('0.3')
    })

    it('shows the name of a choice', () => {
        expect(formatPortValue({type: 'number', value: 1, choices: [{value: 1, display_name: 'Eco'}]})).toBe('Eco')
    })

    it('shows a dash without a value', () => {
        expect(formatPortValue({type: 'number', value: null})).toBe('—')
    })
})

describe('port counts', () => {
    it('counts ports per device, with unknown slaves on the main device', () => {
        expect(portCounts(PORTS, SLAVES, 'hub')).toEqual({hub: 3, s1: 2})
    })

    it('words the count', () => {
        expect(portCountText(1)).toBe('1 port')
        expect(portCountText(0)).toBe('0 ports')
        expect(portCountText(12)).toBe('12 ports')
    })
})

describe('canAddVirtualPort', () => {
    const main = {name: 'hub', virtual_ports: 2} as DeviceAttrs

    it('needs free virtual ports on the main device', () => {
        expect(canAddVirtualPort(main, null, [port('a'), port('v', {virtual: true})])).toBe(true)
        expect(canAddVirtualPort(main, null, [port('v1', {virtual: true}), port('v2', {virtual: true})])).toBe(false)
        expect(canAddVirtualPort({name: 'hub'} as DeviceAttrs, null, [])).toBe(false)
    })

    it('needs an online slave with free virtual ports', () => {
        const virtual = [port('s1.v', {virtual: true})]
        expect(canAddVirtualPort(main, SLAVES.s1, virtual)).toBe(true)
        expect(canAddVirtualPort(main, slave('s1', {online: false}), virtual)).toBe(false)
        expect(canAddVirtualPort(main, SLAVES.s1, [...virtual, port('s1.w', {virtual: true})])).toBe(false)
    })
})
