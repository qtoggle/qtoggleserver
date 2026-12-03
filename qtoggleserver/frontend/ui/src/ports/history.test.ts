import {describe, expect, it} from 'vitest'

import {
    clampRange, historyPoints, nextRange, optionPath, panRange, previousRange, readOptions, resizeRange, showPoints,
    TIME_WINDOWS, windowForSpan, withMargin, zoomRange
} from './history'

const H = 3600 * 1000

describe('windows', () => {
    it('lists the old windows', () => {
        expect(TIME_WINDOWS).toEqual([60, 600, 3600, 86400, 604800, 2678400, 31622400, 315532800])
    })

    it('finds the largest window that fits a span', () => {
        expect(windowForSpan(24 * H)).toBe(86400)
        expect(windowForSpan(24 * H - 1)).toBe(86400)
        expect(windowForSpan(25 * H)).toBe(86400)
        expect(windowForSpan(30 * 1000)).toBeNull()
        expect(windowForSpan(1e13)).toBe(315532800)
    })
})

describe('ranges', () => {
    it('adds a 10% margin on each side', () => {
        expect(withMargin({from: 1000, to: 2000})).toEqual({from: 900, to: 2100})
    })

    it('resizes keeping the end', () => {
        expect(resizeRange({from: 0, to: 10 * H}, H)).toEqual({from: 9 * H, to: 10 * H})
    })

    it('goes to the previous window', () => {
        expect(previousRange({from: 9 * H, to: 10 * H}, H)).toEqual({from: 8 * H, to: 9 * H})
    })

    it('goes to the next window and stops at now', () => {
        expect(nextRange({from: 5 * H, to: 6 * H}, H, 20 * H)).toEqual({from: 6 * H, to: 7 * H})
        expect(nextRange({from: 9 * H, to: 10 * H}, H, 10.5 * H)).toEqual({from: 9.5 * H, to: 10.5 * H})
    })

    it('keeps a range in the past', () => {
        expect(clampRange({from: 9 * H, to: 12 * H}, 10 * H)).toEqual({from: 7 * H, to: 10 * H})
        expect(clampRange({from: 5, to: 5}, 10 * H).to - 5).toBe(1000)
    })

    it('zooms around an anchor', () => {
        expect(zoomRange({from: 0, to: 100 * H}, 0.5, 0, 200 * H)).toEqual({from: 0, to: 50 * H})
        expect(zoomRange({from: 0, to: 100 * H}, 0.5, 1, 200 * H)).toEqual({from: 50 * H, to: 100 * H})
        expect(zoomRange({from: 0, to: 100 * H}, 2, 0.5, 200 * H)).toEqual({from: -50 * H, to: 150 * H})
        expect(zoomRange({from: 0, to: 100 * H}, 2, 1, 100 * H)).toEqual({from: -100 * H, to: 100 * H})
    })

    it('pans by a share of the span but not into the future', () => {
        expect(panRange({from: 0, to: 10 * H}, 0.5, 100 * H)).toEqual({from: 5 * H, to: 15 * H})
        expect(panRange({from: 0, to: 10 * H}, 0.5, 12 * H)).toEqual({from: 2 * H, to: 12 * H})
    })
})

describe('options', () => {
    it('uses the same pref path as the old UI, split at dots', () => {
        expect(optionPath('temp', 'smooth')).toEqual(['ports', 'temp', 'history_chart', 'smooth'])
        expect(optionPath('hub.temp', 'min')).toEqual(['ports', 'hub', 'temp', 'history_chart', 'min'])
    })

    it('defaults from the port', () => {
        expect(readOptions(undefined, {type: 'number', min: 0, max: 50})).toEqual(
            {smooth: false, fillArea: false, showDataPoints: false, min: 0, max: 50}
        )
        expect(readOptions({}, {type: 'boolean', min: 0, max: 1})).toEqual(
            {smooth: false, fillArea: true, showDataPoints: false, min: null, max: null}
        )
    })

    it('prefers saved values, even empty limits', () => {
        const saved = {smooth: true, fillArea: true, showDataPoints: null, min: null, max: 9}
        expect(readOptions(saved, {type: 'number', min: 0, max: 50})).toEqual(saved)
    })

    it('ignores saved values of a wrong type', () => {
        expect(readOptions({smooth: 1, showDataPoints: 'x', min: 'a'}, {type: 'number'}).showDataPoints).toBe(false)
    })
})

describe('points', () => {
    const options = {smooth: false, fillArea: false, showDataPoints: false, min: null, max: null}
    const samples = Array.from({length: 40}, (_, i) => ({timestamp: i, value: i % 2 ? 10 : 0}))

    it('maps booleans to 0 and 1', () => {
        expect(historyPoints([{timestamp: 1, value: true}, {timestamp: 2, value: false}], options, true))
            .toEqual([{x: 1, y: 1}, {x: 2, y: 0}])
    })

    it('rounds numbers', () => {
        expect(historyPoints([{timestamp: 1, value: 1.23456789}], options, false)).toEqual([{x: 1, y: 1.234568}])
    })

    it('smooths with a window of 5% of the points', () => {
        const plain = historyPoints(samples, options, false)
        const smooth = historyPoints(samples, {...options, smooth: true}, false)
        expect(plain[1]!.y).toBe(10)
        expect(smooth[1]!.y).toBeCloseTo(5)
    })

    it('does not smooth booleans or short series', () => {
        const flat = historyPoints(samples.slice(0, 10), {...options, smooth: true}, false)
        expect(flat[1]!.y).toBe(10)
        expect(historyPoints(samples, {...options, smooth: true}, true)[1]!.y).toBe(1)
    })

    it('shows points in auto mode while few are in view', () => {
        expect(showPoints(null, 300)).toBe(false)
        expect(showPoints(null, 200)).toBe(true)
        expect(showPoints(true, 300)).toBe(true)
        expect(showPoints(false, 10)).toBe(false)
    })
})
