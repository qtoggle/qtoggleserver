import {describe, expect, it} from 'vitest'

import {resolveColor} from './colors'

describe('resolveColor', () => {
    it('maps the old color names', () => {
        expect(resolveColor('@red-color')).toBe('#ff7c7c')
        expect(resolveColor('@interactive-color')).toBe('var(--ui-primary)')
        expect(resolveColor('#123abc')).toBe('#123abc')
        expect(resolveColor('@nope-color', 'black')).toBe('black')
        expect(resolveColor('url(x)', 'black')).toBe('black')
        expect(resolveColor(undefined)).toBe('#62abea')
    })
})
