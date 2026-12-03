import {describe, expect, it} from 'vitest'

import type {DeviceAttrs, Port, SlaveDevice} from '@/api/types'

import {
    canAddVirtualPort, devicePorts, localId, portEntry, portPath, portSlave, portStatus, sortEntries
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
})

describe('sortEntries', () => {
    it('sorts naturally by label', () => {
        const entries = ['p10', 'p2', 'P1'].map(id => portEntry(port(id), null))
        expect(sortEntries(entries).map(e => e.label)).toEqual(['P1', 'p2', 'p10'])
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
