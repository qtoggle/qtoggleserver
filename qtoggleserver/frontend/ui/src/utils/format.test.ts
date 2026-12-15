import {describe, expect, it} from 'vitest'

import {formatSpan, formatText, formatTimeAgo} from './format'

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
        expect(age(7300)).toMatch(/\(2 h 1 min ago\)$/)
        expect(age(3 * 86400 + 5)).toMatch(/\(3 days ago\)$/)
        expect(age(-30)).toMatch(/\(0 s ago\)$/)
    })

    it('shows the local date and time', () => {
        expect(formatTimeAgo(now / 1000, now)).toMatch(/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d \(0 s ago\)$/)
    })
})

describe('formatSpan', () => {
    it.each([
        [0, '0 s'],
        [1, '1 s'],
        [59, '59 s'],
        [61, '1 min'],
        [3599, '59 min'],
        [3600, '1 h'],
        [3600 + 125, '1 h 2 min'],
        [86400 + 300, '1 day'],
        [86400 + 3600 + 300, '1 day 1 h'],
        [3 * 86400 + 4 * 3600 + 59, '3 days 4 h'],
        [400 * 86400, '400 days']
    ])('turns %i seconds into "%s"', (seconds, text) => {
        expect(formatSpan(seconds)).toBe(text)
    })
})
