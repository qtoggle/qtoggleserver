import {describe, expect, it} from 'vitest'

import {netmaskFromLen, netmaskToLen} from './network'

describe('netmaskFromLen', () => {
    it('turns a length into a dotted netmask', () => {
        expect(netmaskFromLen(24)).toBe('255.255.255.0')
        expect(netmaskFromLen(20)).toBe('255.255.240.0')
        expect(netmaskFromLen(32)).toBe('255.255.255.255')
        expect(netmaskFromLen(1)).toBe('128.0.0.0')
        expect(netmaskFromLen(0)).toBe('0.0.0.0')
    })
})

describe('netmaskToLen', () => {
    it('turns a dotted netmask into a length', () => {
        expect(netmaskToLen('255.255.255.0')).toBe(24)
        expect(netmaskToLen('255.255.240.0')).toBe(20)
        expect(netmaskToLen('255.255.255.255')).toBe(32)
        expect(netmaskToLen('0.0.0.0')).toBe(0)
    })

    it('gives 0 for anything that is not a netmask', () => {
        expect(netmaskToLen('')).toBe(0)
        expect(netmaskToLen('abc')).toBe(0)
    })

    it('round trips every length', () => {
        for (let len = 0; len <= 32; len++) {
            expect(netmaskToLen(netmaskFromLen(len))).toBe(len)
        }
    })
})
