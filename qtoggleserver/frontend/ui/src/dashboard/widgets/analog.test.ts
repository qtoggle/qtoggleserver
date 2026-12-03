import {describe, expect, it} from 'vitest'

import type {Port} from '@/api/types'

import {analogConfig, analogText, analogTicks, clampValue, colorAt, roundForWrite, snapFactor} from './analog'

describe('analog widgets', () => {
    it('reads configs with the old defaults', () => {
        const config = analogConfig({portId: 'p', snap: 'weird'})
        expect(config).toMatchObject({min: 0, max: 100, decimals: 0, snap: 'none', displayValue: true, ticksStep: 1})
    })

    it('takes min, max and strict snapping from custom ticks for multi-value sliders', () => {
        const customTicks = [{value: 10, label: 'Low'}, {value: 30, label: 'High'}, {value: 20, label: 'Mid'}]
        const config = analogConfig({customTicks, min: 0, max: 100}, true)
        expect(config).toMatchObject({min: 10, max: 30, snap: 'strict'})
        // Evenly spaced, in stored order, as before.
        expect(analogTicks(config, true).map(t => t.factor)).toEqual([0, 0.5, 1])
    })

    it('spreads generated ticks from min to max', () => {
        const config = analogConfig({min: 0, max: 10, ticksCount: 3, decimals: 1, unit: 'V', displayTicksUnits: true})
        expect(analogTicks(config)).toEqual([
            {value: 0, label: '0.0V', factor: 0},
            {value: 5, label: '5.0V', factor: 0.5},
            {value: 10, label: '10.0V', factor: 1}
        ])
    })

    it('clamps values, also with min above max', () => {
        expect(clampValue(analogConfig({min: 0, max: 10}), 12)).toBe(10)
        expect(clampValue(analogConfig({min: 10, max: 0}), -3)).toBe(0)
    })

    it('snaps loosely only near a tick, and strictly always', () => {
        const ticks = analogTicks(analogConfig({min: 0, max: 10, ticksCount: 3}))
        expect(snapFactor(ticks, 'loose', 0.47, 0.05)).toEqual({factor: 0.5, dragFactor: 0.5, tick: ticks[1]})
        expect(snapFactor(ticks, 'loose', 0.3, 0.05)).toEqual({factor: 0.3, dragFactor: 0.3, tick: null})
        expect(snapFactor(ticks, 'strict', 0.3, 0.05)).toEqual({factor: 0.5, dragFactor: 0.3, tick: ticks[1]})
        expect(snapFactor(ticks, 'none', 0.47, 0.05).tick).toBeNull()
    })

    it('shows custom tick labels on their values, else the number and unit', () => {
        const config = analogConfig({unit: '%', decimals: 1, customTicks: [{value: 50, label: 'Half'}]})
        const ticks = analogTicks(config)
        expect(analogText(config, 50, ticks[0]!)).toBe('Half')
        expect(analogText(config, 42.25, null)).toBe('42.3%')
        expect(analogText({...config, displayUnit: false}, 42, null)).toBe('42.0')
    })

    it('mixes colors along the range in CSS', () => {
        const config = analogConfig({min: 0, max: 10, minColor: '@red-color', maxColor: '@green-color'})
        expect(colorAt(config, 2.5)).toBe('color-mix(in srgb, var(--qt-green) 25%, var(--qt-red))')
        expect(colorAt(config, 50)).toBe('color-mix(in srgb, var(--qt-green) 100%, var(--qt-red))')
    })

    it('rounds before writing', () => {
        const config = analogConfig({decimals: 1})
        const port = {integer: false} as Port
        expect(roundForWrite(config, port, 3.14159)).toBe(3.1)
        expect(roundForWrite(config, {integer: true} as Port, 3.6)).toBe(4)
    })
})
