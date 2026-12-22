import {describe, expect, it} from 'vitest'

import {currentWifi, isConnected, wifiErrors, wifiFromAttrs, wifiToAttrs, withAnyAp} from './wifi'
import type {WifiValue} from './wifi'

const AP = 'AA:BB:CC:DD:EE:FF'
const off = wifiFromAttrs({wifi_ssid: '', wifi_key: '', wifi_bssid: ''})
const home: WifiValue = {on: true, ssid: 'home', key: 'secret', anyAp: true, bssid: ''}

describe('wifiFromAttrs', () => {
    it('reads an empty network name as off', () => {
        expect(off).toEqual({on: false, ssid: '', key: '', anyAp: true, bssid: ''})
    })

    it('reads a set access point as a specific one, and masks the key', () => {
        for (const key of ['set', 'shown by an older device']) {
            expect(wifiFromAttrs({wifi_ssid: 'home', wifi_key: key, wifi_bssid: AP}))
                .toEqual({...home, key: '*****', anyAp: false, bssid: AP})
        }
    })
})

describe('wifiToAttrs', () => {
    it('clears everything when off, even text typed before', () => {
        expect(wifiToAttrs({...home, on: false})).toEqual({wifi_ssid: '', wifi_key: '', wifi_bssid: ''})
    })

    it('leaves the access point out for any', () => {
        expect(wifiToAttrs({...home, bssid: AP})).toEqual({wifi_ssid: 'home', wifi_key: 'secret', wifi_bssid: ''})
    })

    it('leaves out a key that stays the same, but sends one that is cleared', () => {
        expect(wifiToAttrs({...home, key: '*****'})).toEqual({wifi_ssid: 'home', wifi_bssid: ''})
        expect(wifiToAttrs({...home, key: ''})).toEqual({wifi_ssid: 'home', wifi_key: '', wifi_bssid: ''})
    })

    it('sends a specific access point', () => {
        expect(wifiToAttrs({...home, anyAp: false, bssid: AP})).toMatchObject({wifi_bssid: AP})
    })
})

describe('currentWifi and isConnected', () => {
    it('is connected with an access point in use', () => {
        const current = currentWifi({wifi_bssid_current: AP, wifi_signal_strength: 2})
        expect(current).toEqual({bssid: AP, strength: 2})
        expect(isConnected(current)).toBe(true)
    })

    it('is not connected without an access point in use, whatever the strength', () => {
        expect(isConnected(currentWifi({wifi_bssid_current: '', wifi_signal_strength: 0}))).toBe(false)
    })

    it('reads attributes the device does not report as null', () => {
        expect(currentWifi({})).toEqual({bssid: null, strength: null})
        expect(isConnected(currentWifi({}))).toBe(false)
    })

    it('is not connected with a strength of -1', () => {
        expect(isConnected(currentWifi({wifi_bssid_current: AP, wifi_signal_strength: -1}))).toBe(false)
    })
})

describe('withAnyAp', () => {
    it('starts a specific access point from the one in use', () => {
        expect(withAnyAp(home, false, {bssid: AP, strength: 3})).toMatchObject({anyAp: false, bssid: AP})
    })

    it('keeps one typed before', () => {
        const typed = {...home, bssid: '11:22:33:44:55:66'}
        expect(withAnyAp(typed, false, {bssid: AP, strength: 3}).bssid).toBe('11:22:33:44:55:66')
    })

    it('clears it for any', () => {
        expect(withAnyAp({...home, anyAp: false, bssid: AP}, true, {bssid: '', strength: null}))
            .toEqual(home)
    })
})

describe('wifiErrors', () => {
    it('has none when off, or for a valid setup', () => {
        expect(wifiErrors({...off, ssid: ''})).toEqual({})
        expect(wifiErrors(home)).toEqual({})
        expect(wifiErrors({...home, key: ''})).toEqual({})
    })

    it('needs a network name when on', () => {
        expect(wifiErrors({...home, ssid: ''})).toHaveProperty('ssid')
    })

    it('needs a valid address for a specific access point', () => {
        expect(wifiErrors({...home, anyAp: false, bssid: ''})).toHaveProperty('bssid')
        expect(wifiErrors({...home, anyAp: false, bssid: 'AA:BB:CC'})).toHaveProperty('bssid')
        expect(wifiErrors({...home, anyAp: false, bssid: AP})).toEqual({})
    })
})
