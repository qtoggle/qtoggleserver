import {describe, expect, it} from 'vitest'

import type {Port} from '@/api/types'

import {onOffButtonState, onOffButtonValue, onOffIndicatorState, pushButtonValue, textIndicatorDisplay} from './logic'

function bool(value: boolean | null): Port {
    return {id: 'b', type: 'boolean', display_name: '', writable: true, enabled: true, value}
}

function num(value: number | null): Port {
    return {id: 'n', type: 'number', display_name: '', writable: true, enabled: true, value}
}

describe('OnOffButton', () => {
    it('reads booleans, inverted or not', () => {
        expect(onOffButtonState(bool(true), {})).toBe(true)
        expect(onOffButtonState(bool(true), {inverted: true})).toBe(false)
        expect(onOffButtonState(bool(null), {})).toBeNull()
        expect(onOffButtonValue(bool(false), {inverted: true}, true)).toBe(false)
    })

    it('reads numbers only at the on and off values', () => {
        const config = {onValue: 5, offValue: 2}
        expect(onOffButtonState(num(5), config)).toBe(true)
        expect(onOffButtonState(num(2), config)).toBe(false)
        expect(onOffButtonState(num(3), config)).toBeNull()
        expect(onOffButtonState(num(1), {})).toBe(true)
        expect(onOffButtonValue(num(2), config, true)).toBe(5)
    })
})

describe('OnOffIndicator', () => {
    it('treats a null on or off value as "not the other one"', () => {
        expect(onOffIndicatorState(num(7), {offValue: 0, onValue: null})).toBe(true)
        expect(onOffIndicatorState(num(0), {offValue: 0, onValue: null})).toBe(false)
        expect(onOffIndicatorState(num(7), {onValue: 1, offValue: null})).toBe(false)
        expect(onOffIndicatorState(num(7), {onValue: 1, offValue: 0})).toBeNull()
        expect(onOffIndicatorState(bool(false), {inverted: true})).toBe(true)
    })

    it('uses 0 and 1 for missing off and on values', () => {
        expect(onOffIndicatorState(num(1), {})).toBe(true)
        expect(onOffIndicatorState(num(0), {})).toBe(false)
        expect(onOffIndicatorState(num(7), {})).toBeNull()
    })
})

describe('TextIndicator', () => {
    it('shows boolean texts and colors', () => {
        expect(textIndicatorDisplay(bool(true), {})).toEqual({text: 'On', color: '@blue-color'})
        expect(textIndicatorDisplay(bool(false), {falseText: 'Closed', falseColor: '@red-color'}))
            .toEqual({text: 'Closed', color: '@red-color'})
        expect(textIndicatorDisplay(bool(null), {})).toEqual({text: '', color: null})
    })

    it('formats numbers with decimals and unit', () => {
        expect(textIndicatorDisplay(num(21.456), {decimals: 1, unit: '°C', color: '@green-color'}))
            .toEqual({text: '21.5°C', color: '@green-color'})
        expect(textIndicatorDisplay(num(3), {unit: 'W', displayUnit: false}).text).toBe('3')
        expect(textIndicatorDisplay(num(3), {customText: true, text: 'Now {{value}}!', unit: 'W'}).text).toBe('Now 3W!')
        expect(textIndicatorDisplay(num(null), {unit: 'W'}).text).toBe('')
    })

    it('uses custom values, falling back to the first', () => {
        const customValues = [
            {value: 0, text: 'Idle', color: '@gray-color'},
            {value: 1, text: 'Busy', color: '@red-color'}
        ]
        expect(textIndicatorDisplay(num(1), {customValues})).toEqual({text: 'Busy', color: '@red-color'})
        expect(textIndicatorDisplay(num(9), {customValues}).text).toBe('Idle')
    })
})

describe('PushButton', () => {
    it('writes pressed and released values', () => {
        expect(pushButtonValue(bool(false), {}, true)).toBe(true)
        expect(pushButtonValue(bool(false), {inverted: true}, true)).toBe(false)
        expect(pushButtonValue(num(0), {pressedValue: 3, releasedValue: 1}, false)).toBe(1)
        expect(pushButtonValue(num(0), {}, true)).toBe(1)
    })
})
