import {describe, expect, it} from 'vitest'

import type {DiscoveredDevice} from '@/api/endpoints'

import {
    adoptAttrs, adoptedDeviceBody, adoptErrors, discoveredRow, discoveredRows, rowSearchText, SCAN_TIMEOUT,
    scanProgress
} from './discover'
import type {AdoptSettings} from './discover'

function device(attrs: Record<string, unknown>, extra: Partial<DiscoveredDevice> = {}): DiscoveredDevice {
    return {mac_address: 'aa:bb', ip_address: '10.0.0.7', hostname: 'dev7.local', timestamp: 1, scheme: 'http',
        port: 80, path: '/api', admin_password: 'generated', attrs, ...extra}
}

const SETTINGS: AdoptSettings = {
    ssid: 'home', key: 'secret', useIpAddresses: false, useCustomPassword: false, customPassword: ''
}

describe('discovered rows', () => {
    it('fall back to the name and sort by label', () => {
        expect(discoveredRow(device({name: 'a'}))).toMatchObject({name: 'a', label: 'a'})
        const rows = discoveredRows([device({name: 'b', display_name: 'Zed'}), device({name: 'c'}),
            device({name: 'a', display_name: 'Bee'})])
        expect(rows.map(r => r.name)).toEqual(['a', 'c', 'b'])
        expect(rowSearchText(rows[0]!)).toBe('Bee a')
    })
})

describe('scanProgress', () => {
    it('grows to 100 over the timeout and stays there', () => {
        expect(scanProgress(0)).toBe(0)
        expect(scanProgress(SCAN_TIMEOUT * 500)).toBe(50)
        expect(scanProgress(SCAN_TIMEOUT * 5000)).toBe(100)
    })
})

describe('adoptErrors', () => {
    const HUB = {admin_password: 'set', wifi_ssid: 'home', wifi_key: 'set'}

    it('needs the key of the network of the hub', () => {
        expect(adoptErrors({...SETTINGS, key: ''}, HUB)).toEqual(['key'])
        expect(adoptErrors({...SETTINGS, key: ''}, {...HUB, wifi_key: ''})).toEqual([])
        expect(adoptErrors({...SETTINGS, ssid: 'open', key: ''}, HUB)).toEqual([])
    })

    it('needs a network name', () => {
        expect(adoptErrors(SETTINGS, HUB)).toEqual([])
        expect(adoptErrors({...SETTINGS, ssid: '  '}, HUB)).toEqual(['ssid'])
    })

    it('needs a custom password when it is on', () => {
        expect(adoptErrors({...SETTINGS, useCustomPassword: true}, HUB)).toEqual(['customPassword'])
    })

    it('needs a hub admin password unless a custom one is used', () => {
        expect(adoptErrors(SETTINGS, {})).toEqual(['adminPassword'])
        expect(adoptErrors({...SETTINGS, useCustomPassword: true, customPassword: 'x'}, {})).toEqual([])
    })
})

describe('adoptAttrs', () => {
    it('sends only the network, so the server makes the passwords', () => {
        expect(adoptAttrs(SETTINGS, device({name: 'a'}))).toEqual({wifi_ssid: 'home', wifi_key: 'secret'})
    })

    it('sets a custom password on the levels the device has', () => {
        const custom = {...SETTINGS, useCustomPassword: true, customPassword: 'pw'}
        expect(adoptAttrs(custom, device({name: 'a'})))
            .toEqual({wifi_ssid: 'home', wifi_key: 'secret', admin_password: 'pw'})
        expect(adoptAttrs(custom, device({name: 'a', normal_password: '', viewonly_password: ''})))
            .toMatchObject({admin_password: 'pw', normal_password: 'pw', viewonly_password: 'pw'})
    })
})

describe('adoptedDeviceBody', () => {
    it('uses the hostname, or the IP address when asked', () => {
        const configured = device({name: 'a'})
        expect(adoptedDeviceBody(configured, false))
            .toEqual({scheme: 'http', host: 'dev7.local', port: 80, path: '/api', admin_password: 'generated'})
        expect(adoptedDeviceBody(configured, true)).toMatchObject({host: '10.0.0.7'})
    })
})
