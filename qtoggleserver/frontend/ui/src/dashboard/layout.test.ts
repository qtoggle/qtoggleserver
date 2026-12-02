import {describe, expect, it} from 'vitest'

import {computeCellSize} from './layout'

describe('computeCellSize', () => {
    it('fits the width on small screens', () => {
        expect(computeCellSize({width: 390, height: 300, columns: 4, rows: 8, smallScreen: true})).toBe(95)
    })

    it('fits the tighter dimension on large screens', () => {
        expect(computeCellSize({width: 1000, height: 2000, columns: 5, rows: 5, smallScreen: false})).toBe(200)
        expect(computeCellSize({width: 2000, height: 800, columns: 4, rows: 8, smallScreen: false})).toBe(200)
    })

    it('keeps the panel at least half as wide as the room', () => {
        // By height a cell would be 50 px, leaving the panel 250 px wide of 1600.
        expect(computeCellSize({width: 1600, height: 500, columns: 5, rows: 10, smallScreen: false})).toBe(160)
    })

    it('caps cells at a tenth of the larger dimension, rounded down to 5 px', () => {
        expect(computeCellSize({width: 1000, height: 1000, columns: 1, rows: 1, smallScreen: false})).toBe(100)
        expect(computeCellSize({width: 1003, height: 1003, columns: 7, rows: 7, smallScreen: false})).toBe(100)
        expect(computeCellSize({width: 0, height: 0, columns: 5, rows: 5, smallScreen: false})).toBe(0)
    })
})
