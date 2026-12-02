import {describe, expect, it} from 'vitest'

import {acceptLiveSample, lineChartConfig, lineChartPoints} from './line-chart'

describe('lineChartConfig', () => {
    it('uses the old defaults', () => {
        const config = lineChartConfig({portId: 'p'})
        expect(config).toMatchObject({interval: 86400000, min: null, max: null, multiplier: 1, decimals: 1,
            smoothLevel: 0, fillArea: false, inverted: false})
        expect(lineChartConfig({timeInterval: 60, min: 0, smoothLevel: 9}))
            .toMatchObject({interval: 60000, min: 0, smoothLevel: 3})
    })
})

describe('lineChartPoints', () => {
    const samples = [{timestamp: 1, value: 1.234}, {timestamp: 2, value: 2}]

    it('scales and rounds numbers', () => {
        const config = lineChartConfig({multiplier: 10, decimals: 0})
        expect(lineChartPoints(samples, config, false)).toEqual([{x: 1, y: 12}, {x: 2, y: 20}])
    })

    it('plots on as 1, unless inverted', () => {
        const values = [{timestamp: 1, value: true}, {timestamp: 2, value: false}]
        expect(lineChartPoints(values, lineChartConfig({}), true).map(p => p.y)).toEqual([1, 0])
        expect(lineChartPoints(values, lineChartConfig({inverted: true}), true).map(p => p.y)).toEqual([0, 1])
    })

    it('smooths numbers by level', () => {
        const many = Array.from({length: 100}, (_, i) => ({timestamp: i, value: i % 2 ? 10 : 0}))
        const ys = lineChartPoints(many, lineChartConfig({smoothLevel: 3, decimals: 0}), false).map(p => p.y)
        expect(ys.slice(40, 60).every(y => y === 5)).toBe(true)
    })
})

describe('acceptLiveSample', () => {
    it('skips values faster than the port\'s history interval', () => {
        expect(acceptLiveSample(undefined, 5000, 10)).toBe(true)
        expect(acceptLiveSample({timestamp: 0, value: 1}, 5000, 10)).toBe(false)
        expect(acceptLiveSample({timestamp: 0, value: 1}, 10000, 10)).toBe(true)
        expect(acceptLiveSample({timestamp: 0, value: 1}, 1, -1)).toBe(true)
    })
})
