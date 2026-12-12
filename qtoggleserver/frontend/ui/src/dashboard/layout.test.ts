import {describe, expect, it} from 'vitest'

import {computeCellSize, panelFit, panelPadding, snapPadding} from './layout'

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

    it('pads the side the panel fits', () => {
        expect(computeCellSize({...room, fit: 'width', padding: 10})).toBe(160)
        expect(computeCellSize({...room, fit: 'reflow', padding: 10})).toBe(160)
        expect(computeCellSize({...room, fit: 'height', padding: 10})).toBe(96)
        // Fitting both, only the tighter side is padded.
        expect(computeCellSize({...room, fit: 'both', padding: 10})).toBe(96)
        expect(computeCellSize({...room, height: 2000, fit: 'both', padding: 10})).toBe(160)
    })

    it('rounds down to whole pixels', () => {
        expect(computeCellSize({...room, width: 1003, fit: 'width'})).toBe(200)
        expect(computeCellSize({...room, width: 0, fit: 'width'})).toBe(0)
    })
})

describe('panelFit', () => {
    it('reads the panel field, else the default', () => {
        expect(panelFit({fit: {landscape: 'height'}}, 'landscape')).toBe('height')
        expect(panelFit({fit: {landscape: 'height'}}, 'portrait')).toBe('width')
        expect(panelFit({}, 'landscape')).toBe('width')
        expect(panelFit({fit: {landscape: 'bogus'}}, 'landscape')).toBe('width')
    })
})

describe('panelPadding', () => {
    it('reads the panel field for the screen shape, limited to 0-33, else none', () => {
        expect(panelPadding({padding: {landscape: 5, portrait: 12}}, 'landscape')).toBe(5)
        expect(panelPadding({padding: {landscape: 5, portrait: 12}}, 'portrait')).toBe(12)
        expect(panelPadding({padding: {landscape: 40}}, 'landscape')).toBe(33)
        expect(panelPadding({padding: {landscape: -3}}, 'landscape')).toBe(0)
        expect(panelPadding({padding: {landscape: 'x'}}, 'landscape')).toBe(0)
        expect(panelPadding({padding: {landscape: 5}}, 'portrait')).toBe(0)
        expect(panelPadding({}, 'landscape')).toBe(0)
    })
})

describe('snapPadding', () => {
    it('lands next to a snap value on it', () => {
        expect(snapPadding(9, 8)).toBe(10)
        expect(snapPadding(11, 12)).toBe(10)
        expect(snapPadding(21, 22)).toBe(20)
        expect(snapPadding(26, 27)).toBe(25)
        expect(snapPadding(12, 13)).toBe(12)
    })

    it('moves off a snap value freely', () => {
        expect(snapPadding(11, 10)).toBe(11)
        expect(snapPadding(14, 15)).toBe(14)
    })

    it('lands on the next snap value when moving from another one', () => {
        expect(snapPadding(14, 10)).toBe(15)
        expect(snapPadding(21, 15)).toBe(20)
    })
})
