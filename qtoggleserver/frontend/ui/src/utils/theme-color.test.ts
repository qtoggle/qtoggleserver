import {describe, expect, it} from 'vitest'

import {cssColorToHex} from './theme-color'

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
