import {describe, expect, it} from 'vitest'

import type {DeviceAttrs, SlaveDevice} from '@/api/types'

import {deviceEntries, slaveStatus} from './devices'

const MAIN = {name: 'hub', display_name: 'Hub'} as DeviceAttrs

function slave(name: string, extra: Partial<SlaveDevice> = {}, displayName = ''): SlaveDevice {
    return {name, enabled: true, online: false, poll_interval: 10, listen_enabled: false,
        attrs: {name, display_name: displayName}, ...extra} as SlaveDevice
}

describe('slaveStatus', () => {
    it('tells the states apart', () => {
        expect(slaveStatus(slave('a', {online: true}))).toBe('online')
        expect(slaveStatus(slave('a', {poll_interval: 0}))).toBe('permanently-offline')
        expect(slaveStatus(slave('a', {poll_interval: 0, listen_enabled: true}))).toBe('offline')
        expect(slaveStatus(slave('a'))).toBe('offline')
        expect(slaveStatus(slave('a', {enabled: false, poll_interval: 0}))).toBe('disabled')
    })
})

describe('deviceEntries', () => {
    const slaves = [slave('d10', {}, 'Device 10'), slave('d2', {online: true}, 'Device 2'), slave('x', {}, '')]

    it('puts the main device first and sorts slaves naturally by label', () => {
        const entries = deviceEntries(MAIN, slaves, true)
        expect(entries.map(e => e.name)).toEqual(['hub', 'd2', 'd10', 'x'])
        expect(entries[0]).toMatchObject({isMain: true, status: 'main', label: 'Hub'})
        expect(entries[3]?.label).toBe('x')
    })

    it('hides offline slaves, but not the main device', () => {
        expect(deviceEntries(MAIN, slaves, false).map(e => e.name)).toEqual(['hub', 'd2'])
    })
})
