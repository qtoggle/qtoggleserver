import {describe, expect, it} from 'vitest'

import {formatText, formatTimeAgo} from './format'

describe('formatText', () => {
    it('fills in placeholders', () => {
        expect(formatText('a %(x)s b %(y)s', {x: 1, y: 'z'})).toBe('a 1 b z')
    })
})

describe('formatTimeAgo', () => {
    const now = 1_700_000_000_000

    it('says never for no time', () => {
        expect(formatTimeAgo(0, now)).toBe('(never)')
        expect(formatTimeAgo(null, now)).toBe('(never)')
    })

    it('shows the age in the largest fitting unit', () => {
        const age = (seconds: number): string => formatTimeAgo(now / 1000 - seconds, now)
        expect(age(5)).toMatch(/\(5 s ago\)$/)
        expect(age(150)).toMatch(/\(2 min ago\)$/)
        expect(age(7300)).toMatch(/\(2 h ago\)$/)
        expect(age(3 * 86400 + 5)).toMatch(/\(3 days ago\)$/)
        expect(age(-30)).toMatch(/\(0 s ago\)$/)
    })

    it('shows the local date and time', () => {
        expect(formatTimeAgo(now / 1000, now)).toMatch(/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d \(0 s ago\)$/)
    })
})
