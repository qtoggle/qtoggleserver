import {describe, expect, it} from 'vitest'

import type {Port} from '@/api/types'

import {appendRow, paletteColor, removeAt, replaceAt, spreadValues, valueBounds} from './lists'

describe('list editing', () => {
    it('changes one row without touching the others', () => {
        const rows = [{a: 1, b: 'x'}, {a: 2, b: 'y'}]
        expect(replaceAt(rows, 1, {a: 5})).toEqual([{a: 1, b: 'x'}, {a: 5, b: 'y'}])
        expect(rows[1]!.a).toBe(2)
    })

    it('keeps the minimum number of rows on remove', () => {
        expect(removeAt([1, 2, 3], 1)).toEqual([1, 3])
        expect(removeAt([1, 2], 0, 2)).toEqual([1, 2])
    })

    it('keeps the maximum number of rows on add', () => {
        expect(appendRow([1], 2)).toEqual([1, 2])
        expect(appendRow([1, 2], 3, 2)).toEqual([1, 2])
    })

    it('spreads values evenly', () => {
        expect(spreadValues(0, 10, 3)).toEqual([0, 5, 10])
        expect(spreadValues(4, 10, 1)).toEqual([4])
    })

    it('takes value bounds from a port', () => {
        expect(valueBounds(undefined)).toEqual({min: undefined, max: undefined, step: undefined})
        const port = {min: 0, max: 9, integer: true} as Port
        expect(valueBounds(port)).toEqual({min: 0, max: 9, step: 1})
        expect(valueBounds({...port, step: 3})).toEqual({min: 0, max: 9, step: 3})
    })

    it('cycles through colors', () => {
        expect(paletteColor(0)).toBe('@blue-color')
        expect(paletteColor(7)).toBe(paletteColor(0))
    })
})
