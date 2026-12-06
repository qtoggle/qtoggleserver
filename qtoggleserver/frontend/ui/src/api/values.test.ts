import {describe, expect, it} from 'vitest'

import {roundPortValue} from './values'

describe('roundPortValue', () => {
    it('rounds numbers to 6 decimals and leaves other values', () => {
        expect(roundPortValue(2.1234567891)).toBe(2.123457)
        expect(roundPortValue(0.1 + 0.2)).toBe(0.3)
        expect(roundPortValue(true)).toBe(true)
        expect(roundPortValue(null)).toBe(null)
    })
})
