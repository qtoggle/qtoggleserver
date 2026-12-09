import {describe, expect, it} from 'vitest'

import {contrastRatio, cssColorChannels, cssColorToHex} from './theme-color'

describe('cssColorToHex', () => {
    it('converts rgb() colors', () => {
        expect(cssColorToHex('rgb(20, 23, 29)')).toBe('#14171d')
        expect(cssColorToHex('rgba(20, 23, 29, 0.5)')).toBe('#14171d')
    })

    it('converts color(srgb) colors, as color-mix() computes to', () => {
        expect(cssColorToHex('color(srgb 0.960784 0.968627 0.968627)')).toBe('#f5f7f7')
    })

    it('rejects other color spaces', () => {
        expect(cssColorToHex('oklch(0.5 0.1 200)')).toBeNull()
    })
})

describe('cssColorChannels', () => {
    it('reads rgb() and color(srgb) colors', () => {
        expect(cssColorChannels('rgb(20, 23, 29)')).toEqual([20, 23, 29])
        expect(cssColorChannels('color(srgb 1 0 0.5)')).toEqual([255, 0, 127.5])
    })
})

describe('contrastRatio', () => {
    it('gives 21 for black on white and 1 for equal colors', () => {
        expect(contrastRatio([0, 0, 0], [255, 255, 255])).toBeCloseTo(21)
        expect(contrastRatio([247, 229, 109], [247, 229, 109])).toBe(1)
    })

    it('does not depend on the order', () => {
        expect(contrastRatio([81, 161, 255], [20, 23, 29])).toBe(contrastRatio([20, 23, 29], [81, 161, 255]))
    })
})
