import {afterEach, describe, expect, it} from 'vitest'

import {fieldKind, orderedAttrdefs, validateAttr, valueFromUI, valueToUI} from './build'
import {
    deviceAttrdefs, NO_EVENT_DEVICE_ATTRS, preprocessDeviceAttrs, STD_DEVICE_ATTRDEFS
} from './device'
import {provisioningConfigs, resetProvisioningConfigs} from './provisioning'

const names = (attrs: Record<string, unknown>): string[] => orderedAttrdefs(deviceAttrdefs(attrs)).map(e => e.name)

describe('STD_DEVICE_ATTRDEFS', () => {
    it('gives every definition a group and an order', () => {
        expect(Object.values(STD_DEVICE_ATTRDEFS).every(def => def.group && def.order)).toBe(true)
    })

    it('has the passwords as password fields that warn when empty', () => {
        for (const name of ['admin_password', 'normal_password', 'viewonly_password', 'wifi_key']) {
            expect(fieldKind(STD_DEVICE_ATTRDEFS[name]!)).toBe('password')
        }
        expect(STD_DEVICE_ATTRDEFS.admin_password!.checkWarning!('')).toMatch(/extremely unsafe/)
        expect(STD_DEVICE_ATTRDEFS.admin_password!.checkWarning!('*****')).toBeNull()
    })

    it('shows the uptime as a span, with no unit', () => {
        const def = STD_DEVICE_ATTRDEFS.uptime!
        expect(valueToUI(def, 2 * 86400 + 3 * 3600)).toBe('2 days 3 h')
        expect(def.unit).toBeUndefined()
    })

    it('offers the time zones of the browser, UTC, and the one the device uses', () => {
        const zones = (timezone: string) => deviceAttrdefs({timezone}).timezone!.choices!.map(choice => choice.value)
        expect(fieldKind(STD_DEVICE_ATTRDEFS.timezone!)).toBe('select')
        expect(zones('UTC')).toEqual(expect.arrayContaining(['Europe/Bucharest', 'UTC']))
        expect(zones('UTC')).not.toContain('Etc/GMT+3')
        expect(zones('Etc/GMT+3')).toHaveLength(zones('UTC').length + 1)
        expect(zones('Etc/GMT+3')).toContain('Etc/GMT+3')
        expect(zones('')).not.toContain('')
    })

    it('shows the date as text and writes it back as seconds', () => {
        const def = STD_DEVICE_ATTRDEFS.date!
        const text = valueToUI(def, 1700000000) as string
        expect(text).toMatch(/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/)
        expect(valueFromUI(def, text)).toBe(1700000000)
        expect(validateAttr(def, text)).toBeNull()
        expect(validateAttr(def, 'yesterday')).toBe('Value has an invalid format.')
    })

    it('keeps showing the date as text when the device says that it can not be changed', () => {
        const definitions = {date: {type: 'number', description: 'From the device', modifiable: false}}
        const def = deviceAttrdefs({date: 1700000000, definitions}).date!
        expect(def.modifiable).toBe(false)
        expect(valueToUI(def, 1700000000)).toMatch(/^2023-11-1\d \d{2}:\d{2}:\d{2}$/)
    })

    it('shows the network mask as a dotted address and sends its length', () => {
        const def = STD_DEVICE_ATTRDEFS.ip_netmask!
        expect(fieldKind(def)).toBe('text')
        expect(valueToUI(def, 24)).toBe('255.255.255.0')
        expect(valueToUI(def, 0)).toBe('')
        expect(valueToUI(def, null)).toBe('')
        expect(valueFromUI(def, '255.255.240.0')).toBe(20)
        expect(valueFromUI(def, '')).toBe(0)
        expect(validateAttr(def, '255.255.0')).toBe('Value has an invalid format.')
    })

    it('checks IP addresses and BSSIDs', () => {
        expect(validateAttr(STD_DEVICE_ATTRDEFS.ip_address!, '192.168.1.2')).toBeNull()
        expect(validateAttr(STD_DEVICE_ATTRDEFS.ip_address!, '192.168.1')).not.toBeNull()
        expect(validateAttr(STD_DEVICE_ATTRDEFS.wifi_bssid!, 'AA:bb:CC:dd:EE:ff')).toBeNull()
        expect(validateAttr(STD_DEVICE_ATTRDEFS.wifi_bssid!, 'AA:bb:CC:dd:EE')).not.toBeNull()
        expect(validateAttr(STD_DEVICE_ATTRDEFS.name!, '1bad')).not.toBeNull()
        expect(validateAttr(STD_DEVICE_ATTRDEFS.name!, 'good-name_1')).toBeNull()
    })

    it('shows the status attributes as meters', () => {
        expect(fieldKind(STD_DEVICE_ATTRDEFS.wifi_signal_strength!)).toBe('meter')
        expect(valueToUI(STD_DEVICE_ATTRDEFS.cpu_usage!, 12)).toBe(12)
        expect(STD_DEVICE_ATTRDEFS.cpu_usage!.unit).toBe('%')
        expect(STD_DEVICE_ATTRDEFS.battery_level!.meter).toBe('battery')
        expect(STD_DEVICE_ATTRDEFS.temperature!.meter).toBe('temperature')
    })

    it('flags the attributes that make the device reconnect', () => {
        const reconnecting = Object.entries(STD_DEVICE_ATTRDEFS).filter(([, def]) => def.reconnect).map(([n]) => n)
        expect(reconnecting).toEqual([
            'wifi_ssid', 'wifi_key', 'wifi_bssid', 'ip_address', 'ip_netmask', 'ip_gateway', 'ip_dns'
        ])
    })
})

describe('sensitive attributes', () => {
    it('show as a mask when set, and are edited as passwords', () => {
        for (const name of ['admin_password', 'normal_password', 'viewonly_password', 'wifi_key']) {
            const def = STD_DEVICE_ATTRDEFS[name]!
            expect(fieldKind(def)).toBe('password')
            expect(valueToUI(def, 'set')).toBe('*****')
            expect(valueToUI(def, '')).toBe('')
        }
    })
})

describe('deviceAttrdefs in order', () => {
    const attrs = {name: 'd', display_name: '', version: '1', api_version: '1.4', flags: [], uptime: 5}

    it('shows the attributes the device has, in order, and the passwords always', () => {
        expect(names(attrs)).toEqual([
            'name', 'display_name', 'version', 'api_version', 'admin_password', 'normal_password',
            'viewonly_password', 'uptime', 'flags'
        ])
    })

    it('places own definitions by their group and order, and those without a group last, in Other', () => {
        const entries = orderedAttrdefs(deviceAttrdefs({
            ...attrs,
            tick_interval: 50,
            extra: 1,
            definitions: {
                tick_interval: {display_name: 'Tick Interval', type: 'number', group: 'Advanced', order: 730},
                extra: {type: 'number'}
            }
        }))
        expect(entries.slice(-3).map(e => [e.name, e.def.group])).toEqual(
            [['flags', 'Advanced'], ['tick_interval', 'Advanced'], ['extra', 'Other']]
        )
    })

    it('lets the device definitions refine the standard ones', () => {
        const defs = deviceAttrdefs({...attrs, definitions: {uptime: {unit: 'min'}}})
        expect(defs.uptime).toMatchObject({unit: 'min', group: 'Time', display_name: 'Uptime'})
    })

    it('shows the network settings as one field', () => {
        const network = {ip_address: '', ip_netmask: 0, ip_gateway: '', ip_dns: '', ip_address_current: '10.0.0.37'}
        const defs = deviceAttrdefs({...attrs, ...network})
        expect(Object.keys(defs).filter(name => name.startsWith('ip_'))).toEqual(['ip_config'])
        expect(defs.ip_config).toMatchObject({widget: 'network', reconnect: true, context: {address: '10.0.0.37'}})
        expect(preprocessDeviceAttrs(network).ip_config).toMatchObject({ipAuto: true})
        expect(valueFromUI(defs.ip_config!, preprocessDeviceAttrs(network).ip_config)).toEqual(
            {ip_address: '', ip_netmask: 0, ip_gateway: '', ip_dns: ''}
        )
    })

    it('shows the Wi-Fi settings as one field, with the connection beside them', () => {
        const wifi = {
            wifi_ssid: 'home', wifi_key: 'k', wifi_bssid: '', wifi_bssid_current: 'AA:BB:CC:DD:EE:FF',
            wifi_signal_strength: 2
        }
        const defs = deviceAttrdefs({...attrs, ...wifi})
        expect(Object.keys(defs).filter(name => name.startsWith('wifi_'))).toEqual(['wifi_config'])
        expect(defs.wifi_config).toMatchObject({
            widget: 'wifi', reconnect: true, context: {bssid: 'AA:BB:CC:DD:EE:FF', strength: 2}
        })
        expect(valueFromUI(defs.wifi_config!, preprocessDeviceAttrs(wifi).wifi_config)).toEqual(
            {wifi_ssid: 'home', wifi_bssid: ''}
        )
    })

    it('keeps the plain Wi-Fi fields when a setting is missing', () => {
        const defs = deviceAttrdefs({...attrs, wifi_ssid: 'home'})
        expect(defs.wifi_ssid).toBeDefined()
        expect(defs.wifi_config).toBeUndefined()
    })

    it('groups the definitions', () => {
        const entries = orderedAttrdefs(deviceAttrdefs({...attrs, wifi_ssid: 'x', ip_address: ''}))
        const starts = entries.filter((e, i) => e.def.group !== entries[i - 1]?.def.group).map(e => e.name)
        expect(starts).toEqual(['name', 'admin_password', 'uptime', 'ip_address', 'flags'])
    })
})

describe('NO_EVENT_DEVICE_ATTRS', () => {
    it('holds the attributes that change all the time', () => {
        expect(NO_EVENT_DEVICE_ATTRS).toEqual(['uptime', 'date'])
    })
})

describe('config_name', () => {
    const attrs = {name: 'a', vendor: 'qtoggle/esp8266', config_name: 'relay'}

    afterEach(() => resetProvisioningConfigs())

    it('is a plain text field until configs are known', () => {
        expect(fieldKind(deviceAttrdefs(attrs).config_name!)).toBe('text')
        // A custom value stays possible next to choices.
        expect(deviceAttrdefs(attrs).config_name!.allowCustom).toBe(true)
    })

    it('becomes a choice with a custom entry once configs are known', () => {
        provisioningConfigs.value = [{name: 'esp8266/relay', display_name: 'Relay'}]
        const def = deviceAttrdefs(attrs).config_name!
        expect(fieldKind(def)).toBe('combo')
        expect(def.choices).toEqual([{display_name: 'Relay', value: 'relay'}])
    })

    it('stays text for other vendors', () => {
        provisioningConfigs.value = [{name: 'esp8266/relay', display_name: 'Relay'}]
        expect(fieldKind(deviceAttrdefs({...attrs, vendor: 'acme/x'}).config_name!)).toBe('text')
    })
})
