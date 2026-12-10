import {describe, expect, it} from 'vitest'

import {computeCellSize, panelFit} from './layout'

describe('computeCellSize', () => {
    const room = {width: 1000, height: 600, columns: 5, rows: 5}

    it('fits the width, the height or both', () => {
        expect(computeCellSize({...room, fit: 'width'})).toBe(200)
        expect(computeCellSize({...room, fit: 'height'})).toBe(120)
        expect(computeCellSize({...room, fit: 'both'})).toBe(120)
        expect(computeCellSize({...room, height: 2000, fit: 'both'})).toBe(200)
    })

    it('fits the width when reflowing', () => {
        expect(computeCellSize({...room, fit: 'reflow'})).toBe(200)
    })

    it('rounds down to whole pixels', () => {
        expect(computeCellSize({...room, width: 1003, fit: 'width'})).toBe(200)
        expect(computeCellSize({...room, width: 0, fit: 'width'})).toBe(0)
    })
})

describe('panelFit', () => {
    it('reads the panel field, else the default', () => {
        expect(panelFit({fit: {landscape: 'height'}}, 'landscape')).toBe('height')
        expect(panelFit({fit: {landscape: 'height'}}, 'portrait')).toBe('reflow')
        expect(panelFit({}, 'landscape')).toBe('both')
        expect(panelFit({fit: {landscape: 'bogus'}}, 'landscape')).toBe('both')
    })
})
