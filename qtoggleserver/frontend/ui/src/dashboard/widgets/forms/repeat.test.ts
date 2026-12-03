import {describe, expect, it} from 'vitest'

import {repeatCountFor, repeatState} from './repeat'

describe('repeat count', () => {
    it('reads the stored count', () => {
        expect(repeatState(1)).toEqual({repeat: false, forever: false})
        expect(repeatState(3)).toEqual({repeat: true, forever: false})
        expect(repeatState(0)).toEqual({repeat: true, forever: true})
    })

    it('writes the count for the checkboxes', () => {
        expect(repeatCountFor(false, true, 5)).toBe(1)
        expect(repeatCountFor(true, true, 5)).toBe(0)
        expect(repeatCountFor(true, false, 5)).toBe(5)
        expect(repeatCountFor(true, false, 1)).toBe(2)
    })
})
