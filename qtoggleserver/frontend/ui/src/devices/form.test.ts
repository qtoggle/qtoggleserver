import {describe, expect, it} from 'vitest'

import type {SlaveDevice} from '@/api/types'

import {
    confirmQuestion, deviceFormAttrdefs, deviceFormAttrs, isJustEnabled, pollChoices, POLL_CHOICES, splitChanges,
    willReconnect
} from './form'

const attrsOf = (attrs: Record<string, unknown>): SlaveDevice['attrs'] => attrs as unknown as SlaveDevice['attrs']

function slave(extra: Partial<SlaveDevice> = {}): SlaveDevice {
    return {
        name: 'd', enabled: true, online: true, scheme: 'http', host: 'h', port: 8080, path: '/api', poll_interval: 10,
        listen_enabled: false, last_seen: 5, attrs: {name: 'd', display_name: '', version: '1', flags: []}, ...extra
    } as SlaveDevice
}

describe('pollChoices', () => {
    it('is the old list, starting with disabled', () => {
        expect(POLL_CHOICES).toHaveLength(15)
        expect(POLL_CHOICES[0]).toEqual({display_name: '(disabled)', value: 0})
        expect(POLL_CHOICES.at(-1)).toEqual({display_name: '1 day', value: 86400})
    })

    it('adds an interval that is not in the list, in order', () => {
        const choices = pollChoices(7)
        expect(choices).toHaveLength(16)
        expect(choices[3]).toEqual({display_name: '7 seconds', value: 7})
        expect(pollChoices(10)).toBe(POLL_CHOICES)
    })
})

describe('deviceFormAttrdefs', () => {
    it('has the master fields, then the attributes of an enabled device', () => {
        const defs = deviceFormAttrdefs(slave())
        expect(Object.keys(defs)).toEqual(expect.arrayContaining(['url', 'enabled', 'last_seen', 'name', 'version']))
        expect(defs.last_seen!.order).toBeLessThan(defs.name!.order!)
    })

    it('has only the master fields for a disabled device', () => {
        expect(Object.keys(deviceFormAttrdefs(slave({enabled: false}))).sort())
            .toEqual(['enabled', 'last_seen', 'listen_enabled', 'poll_interval', 'url'])
    })
})

describe('deviceFormAttrs', () => {
    it('mixes the master fields into the attributes and masks passwords', () => {
        const attrs = deviceFormAttrs(slave({attrs: attrsOf({name: 'd', admin_password: 'x'})}), 99)
        expect(attrs).toMatchObject({
            url: 'http://h:8080/api', enabled: true, poll_interval: 10, listen_enabled: false, last_seen: 99,
            admin_password: '*****', name: 'd'
        })
    })

    it('leaves the attributes out for a disabled device', () => {
        expect(deviceFormAttrs(slave({enabled: false}), 1)).not.toHaveProperty('version')
    })
})

describe('splitChanges', () => {
    it('sends all three master fields when one changes, and leaves the master out otherwise', () => {
        const split = splitChanges({poll_interval: 60}, slave({listen_enabled: true}))
        expect(split).toEqual({master: {enabled: true, poll_interval: 60, listen_enabled: true}, attrs: {}})
        expect(splitChanges({display_name: 'X'}, slave())).toEqual({master: null, attrs: {display_name: 'X'}})
    })

    it('keeps the device attributes apart', () => {
        const split = splitChanges({enabled: false, wifi_ssid: 'n'}, slave())
        expect(split.master).toMatchObject({enabled: false})
        expect(split.attrs).toEqual({wifi_ssid: 'n'})
    })
})

const wifiAttrs = attrsOf({name: 'd', display_name: '', wifi_ssid: 'n', ip_address: ''})

describe('confirmQuestion', () => {
    const defs = deviceFormAttrdefs(slave({attrs: wifiAttrs}))

    it('asks about the configuration first, then the name, then a reconnect', () => {
        expect(confirmQuestion({config_name: 'x', name: 'y', wifi_ssid: 'z'}, defs)).toMatch(/configuration/)
        expect(confirmQuestion({name: 'y', wifi_ssid: 'z'}, defs)).toMatch(/rename/)
        expect(confirmQuestion({wifi_ssid: 'z'}, defs)).toMatch(/reconnect/)
    })

    it('does not ask about other changes', () => {
        expect(confirmQuestion({display_name: 'x', timezone: 'UTC'}, defs)).toBeNull()
    })
})

describe('willReconnect', () => {
    it('is true when any changed attribute makes the device reconnect', () => {
        const defs = deviceFormAttrdefs(slave({attrs: wifiAttrs}))
        expect(willReconnect({ip_address: '1.2.3.4'}, defs)).toBe(true)
        expect(willReconnect({display_name: 'x'}, defs)).toBe(false)
        expect(willReconnect({unknown: 1}, defs)).toBe(false)
    })

    it('is true for attributes that a reconnecting field covers', () => {
        const network = {ip_address: '', ip_netmask: 0, ip_gateway: '', ip_dns: ''}
        const defs = deviceFormAttrdefs(slave({attrs: attrsOf({...wifiAttrs, ...network})}))
        expect(defs.ip_dns).toBeUndefined()
        expect(willReconnect({ip_dns: '1.1.1.1'}, defs)).toBe(true)
    })
})

describe('isJustEnabled', () => {
    it('is true for a disabled device that is turned on and can come online by itself', () => {
        const off = slave({enabled: false})
        expect(isJustEnabled({enabled: true, poll_interval: 10, listen_enabled: false}, off)).toBe(true)
        const never = slave({enabled: false, poll_interval: 0})
        expect(isJustEnabled({enabled: true, poll_interval: 0, listen_enabled: false}, never)).toBe(false)
        expect(isJustEnabled({enabled: false, poll_interval: 10, listen_enabled: false}, off)).toBe(false)
        expect(isJustEnabled(null, off)).toBe(false)
    })
})
