import {describe, expect, it} from 'vitest'

import {timeLabel} from './chart-axes'

const at = (h: number, m = 0, s = 0): number => new Date(2026, 11, 9, h, m, s).getTime() / 1000

describe('timeLabel', () => {
    it('shows hours and minutes, and the date at midnight', () => {
        expect(timeLabel(at(14), 7200)).toBe('14:00')
        expect(timeLabel(at(0), 7200)).toBe('Dec 9')
    })

    it('shows seconds for steps under a minute', () => {
        expect(timeLabel(at(14, 5, 30), 10)).toBe('14:05:30')
    })

    it('shows days, then months, for longer steps', () => {
        expect(timeLabel(at(0), 86400)).toBe('Dec 9')
        expect(timeLabel(at(0), 30 * 86400)).toBe('Dec 2026')
    })
})
