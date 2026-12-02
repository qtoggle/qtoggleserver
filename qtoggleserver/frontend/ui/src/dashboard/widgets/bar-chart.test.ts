import {describe, expect, it} from 'vitest'

import {barChartConfig, barValue, barValues, groupEdges, groupLabel} from './bar-chart'

describe('barChartConfig', () => {
    it('picks a bar value that fits the port type', () => {
        expect(barChartConfig({}, false).info).toBe('average')
        expect(barChartConfig({}, true).info).toBe('on-time')
        expect(barChartConfig({barInfo: 'average'}, true).info).toBe('on-time')
        expect(barChartConfig({barInfo: 'changes'}, true).info).toBe('changes')
        expect(barChartConfig({}, false).groups).toEqual({multiplier: 24, unit: 'hour'})
    })
})

describe('groupEdges', () => {
    it('ends with the end of the current group, in local time', () => {
        const now = new Date(2026, 4, 10, 15, 42, 7).getTime()
        const edges = groupEdges({multiplier: 3, unit: 'hour'}, now)
        expect(edges.map(e => new Date(e).getHours())).toEqual([13, 14, 15, 16])
        const months = groupEdges({multiplier: 2, unit: 'month'}, now).map(e => new Date(e))
        expect(months.map(d => [d.getMonth(), d.getDate(), d.getHours()])).toEqual([[3, 1, 0], [4, 1, 0], [5, 1, 0]])
    })
})

describe('groupLabel', () => {
    it('formats by unit', () => {
        const t = new Date(2026, 4, 10, 9, 5, 3).getTime()
        expect(groupLabel(t, 'hour')).toBe('09:00')
        expect(groupLabel(t, 'minute')).toBe('09:05')
        expect(groupLabel(t, 'day')).toBe('10')
        expect(groupLabel(t, 'month', 'en-US')).toBe('May')
    })
})

describe('barValue', () => {
    const s = (timestamp: number, value: number | boolean): {timestamp: number, value: number | boolean} =>
        ({timestamp, value})

    it('computes number values', () => {
        const samples = [s(0, 4), s(1, 1), s(2, 7)]
        expect(barValue('difference', samples, 0, 10)).toBe(3)
        expect(barValue('maximum', samples, 0, 10)).toBe(7)
        expect(barValue('minimum', samples, 0, 10)).toBe(1)
        expect(barValue('average', samples, 0, 10)).toBe(4)
        expect(barValue('average', [], 0, 10)).toBe(0)
    })

    it('counts changes and on/off time, keeping repeated values', () => {
        const samples = [s(10, true), s(20, true), s(30, false), s(50, true)]
        expect(barValue('changes', samples, 0, 100)).toBe(2)
        expect(barValue('on-time', samples, 0, 100)).toBe(20 + 50)
        expect(barValue('off-time', samples, 0, 100)).toBe(10 + 20)
    })
})

describe('barValues', () => {
    it('groups samples, caps the current bar at now, and inverts booleans', () => {
        const config = {...barChartConfig({barInfo: 'on-time', inverted: true, decimals: 0}, true)}
        const samples = [{timestamp: 0, value: false}, {timestamp: 15, value: true}]
        expect(barValues(config, [0, 10, 20, 30], samples, 25)).toEqual([10, 5, 0])
    })

    it('takes differences between edge values', () => {
        const config = barChartConfig({barInfo: 'difference', decimals: 0}, false)
        const edges = [{timestamp: 0, value: 1}, {timestamp: 10, value: 4}, null]
        expect(barValues(config, [0, 10, 20], edges, 15)).toEqual([3, 0])
    })
})
