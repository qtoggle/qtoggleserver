import {describe, expect, it} from 'vitest'

import {incDecNext} from './inc-dec'

describe('incDecNext', () => {
    const config = {min: 0, max: 10, increment: 2}

    it('steps up and down', () => {
        expect(incDecNext(4, config, 1)).toBe(6)
        expect(incDecNext(4, config, -1)).toBe(2)
    })

    it('uses the defaults for a missing config', () => {
        expect(incDecNext(5, {}, 1)).toBe(6)
        expect(incDecNext(5, undefined, -1)).toBe(4)
    })

    it('clamps to the range', () => {
        expect(incDecNext(9, config, 1)).toBe(10)
        expect(incDecNext(1, config, -1)).toBe(0)
    })

    it('does not write when nothing changes', () => {
        expect(incDecNext(10, config, 1)).toBeNull()
        expect(incDecNext(0, config, -1)).toBeNull()
    })

    it('rounds to the increment decimals', () => {
        const tenths = {min: 0, max: 1, increment: 0.1}
        expect(incDecNext(0.1, tenths, 1)).toBe(0.2)
        expect(incDecNext(0.2, tenths, 1)).toBe(0.3)
        expect(incDecNext(0.3, tenths, -1)).toBe(0.2)
        expect(incDecNext(0.7, tenths, 1)).toBe(0.8)
        expect(incDecNext(0.05, {min: 0, max: 1, increment: 0.01}, 1)).toBe(0.06)
    })

    it('treats an unknown value as the minimum', () => {
        expect(incDecNext(null, {min: 5, max: 10, increment: 1}, 1)).toBe(6)
        expect(incDecNext(null, {min: 5, max: 10, increment: 1}, -1)).toBe(5)
    })

    it('pulls a value outside the range back in', () => {
        expect(incDecNext(50, config, 1)).toBe(10)
        expect(incDecNext(-5, config, -1)).toBe(0)
    })
})
