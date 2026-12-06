import {describe, expect, it} from 'vitest'

import type {SlaveDevice} from '@/api/types'

import {deviceRow, deviceRows, rowSearchText, showByPref} from './table'

function slave(name: string, extra: Partial<SlaveDevice> = {}, attrs: Record<string, unknown> = {}): SlaveDevice {
    return {name, enabled: true, online: true, poll_interval: 10, listen_enabled: false, host: '10.0.0.9',
        attrs: {name, display_name: '', ...attrs}, ...extra} as SlaveDevice
}

describe('showByPref', () => {
    it('shows unless the pref says false', () => {
        expect(showByPref(undefined)).toBe(true)
        expect(showByPref(true)).toBe(true)
        expect(showByPref(false)).toBe(false)
    })
})

describe('deviceRow', () => {
    it('shows the old columns, falling back to the host and the name', () => {
        const attrs = {display_name: 'A', ip_address_current: '10.0.0.5', vendor: 'v', version: '1.2'}
        expect(deviceRow(slave('a', {}, attrs)))
            .toEqual({name: 'a', label: 'A', address: '10.0.0.5', vendor: 'v', firmware: '1.2', status: 'online'})
        expect(deviceRow(slave('b', {online: false}))).toMatchObject({label: 'b', address: '10.0.0.9', vendor: ''})
    })
})

describe('deviceRows', () => {
    const slaves = [
        slave('d10', {}, {display_name: 'Device 10'}),
        slave('d2', {}, {display_name: 'Device 2'}),
        slave('off', {online: false}),
        slave('dis', {online: false, enabled: false})
    ]

    it('sorts naturally by label', () => {
        expect(deviceRows(slaves, true, true).map(r => r.name)).toEqual(['d2', 'd10', 'dis', 'off'])
    })

    it('leaves out offline devices, which includes the disabled ones', () => {
        expect(deviceRows(slaves, false, true).map(r => r.name)).toEqual(['d2', 'd10'])
    })

    it('leaves out disabled devices alone', () => {
        expect(deviceRows(slaves, true, false).map(r => r.name)).toEqual(['d2', 'd10', 'off'])
    })
})

describe('rowSearchText', () => {
    it('joins the columns so a search can span them', () => {
        const row = deviceRow(slave('a', {}, {display_name: 'A', vendor: 'acme', version: '1.2'}))
        expect(rowSearchText(row)).toBe('A a 10.0.0.9 acme 1.2')
    })
})
