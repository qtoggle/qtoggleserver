import {describe, expect, it} from 'vitest'

import {
    netmaskChoices, networkErrors, networkFromAttrs, networkToAttrs, withDnsAuto, withIpAuto
} from './network'
import type {NetworkValue} from './network'

const current = {address: '10.0.0.37', netmask: 24, gateway: '10.0.0.1', dns: '10.0.0.2'}
const auto = networkFromAttrs({ip_address: '', ip_netmask: 0, ip_gateway: '', ip_dns: ''})
const manual: NetworkValue = {
    ipAuto: false, address: '192.168.1.10', netmask: 24, gateway: '192.168.1.1', dnsAuto: false, dns: '1.1.1.1'
}

describe('networkFromAttrs', () => {
    it('reads empty settings as automatic', () => {
        expect(auto).toEqual({ipAuto: true, address: '', netmask: null, gateway: '', dnsAuto: true, dns: ''})
    })

    it('reads a static address with its netmask as manual', () => {
        const attrs = {ip_address: '192.168.1.10', ip_netmask: 24, ip_gateway: '192.168.1.1', ip_dns: '1.1.1.1'}
        expect(networkFromAttrs(attrs)).toEqual(manual)
    })

    it('reads an address without a netmask as automatic, as the device does', () => {
        expect(networkFromAttrs({ip_address: '192.168.1.10', ip_netmask: 0, ip_gateway: '', ip_dns: '1.1.1.1'}))
            .toEqual({ipAuto: true, address: '', netmask: null, gateway: '', dnsAuto: false, dns: '1.1.1.1'})
    })
})

describe('networkToAttrs', () => {
    it('clears everything for automatic settings', () => {
        expect(networkToAttrs(auto)).toEqual({ip_address: '', ip_netmask: 0, ip_gateway: '', ip_dns: ''})
    })

    it('keeps a manual DNS server with an automatic address', () => {
        expect(networkToAttrs({...auto, dnsAuto: false, dns: '1.1.1.1'})).toMatchObject({ip_dns: '1.1.1.1'})
    })

    it('sends all manual settings, the netmask as its length', () => {
        expect(networkToAttrs(manual))
            .toEqual({ip_address: '192.168.1.10', ip_netmask: 24, ip_gateway: '192.168.1.1', ip_dns: '1.1.1.1'})
    })
})

describe('switching', () => {
    it('starts manual settings from the ones in use, and goes back without a change', () => {
        const switched = withIpAuto(auto, false, current)
        expect(switched).toEqual({ipAuto: false, ...current, dnsAuto: true})
        expect(withIpAuto(switched, true, current)).toEqual(auto)
    })

    it('keeps a manual DNS server when the address goes back to automatic', () => {
        expect(withIpAuto(manual, true, current)).toMatchObject({ipAuto: true, dnsAuto: false, dns: '1.1.1.1'})
    })

    it('starts a manual DNS server from the one in use', () => {
        const switched = withDnsAuto(auto, false, current)
        expect(switched).toMatchObject({dnsAuto: false, dns: '10.0.0.2'})
        expect(withDnsAuto(switched, true, current)).toEqual(auto)
    })
})

describe('networkErrors', () => {
    it('finds nothing wrong with automatic or good manual settings', () => {
        expect(networkErrors(auto)).toEqual({})
        expect(networkErrors(manual)).toEqual({})
    })

    it('needs every manual setting, as valid addresses', () => {
        const errors = networkErrors({...manual, address: '', netmask: null, gateway: '300.1.1.1', dns: '1.1'})
        expect(Object.keys(errors).sort()).toEqual(['address', 'dns', 'gateway', 'netmask'])
        expect(errors.gateway).toMatch(/IP address such as/)
    })

    it('lets the gateway stay empty, for a device on a local network only', () => {
        expect(networkErrors({...manual, gateway: ''})).toEqual({})
        expect(networkToAttrs({...manual, gateway: ''})).toMatchObject({ip_gateway: ''})
    })

    it('needs the gateway on the same network as the address', () => {
        expect(networkErrors({...manual, gateway: '192.168.2.1'}).gateway).toMatch(/same network/)
        expect(networkErrors({...manual, netmask: 16, gateway: '192.168.2.1'})).toEqual({})
    })

    it('needs a manual DNS server only when it is set to manual', () => {
        expect(networkErrors({...auto, dnsAuto: false})).toHaveProperty('dns')
    })
})

describe('netmaskChoices', () => {
    it('lists the usual netmasks, with the length in bits', () => {
        const choices = netmaskChoices(null)
        expect(choices).toHaveLength(23)
        expect(choices[0]).toEqual({value: 8, display_name: '255.0.0.0 (/8)'})
        expect(choices.find(choice => choice.value === 24)?.display_name).toBe('255.255.255.0 (/24)')
    })

    it('adds a netmask that is set but not usual', () => {
        expect(netmaskChoices(31).at(-1)).toEqual({value: 31, display_name: '255.255.255.254 (/31)'})
    })
})
