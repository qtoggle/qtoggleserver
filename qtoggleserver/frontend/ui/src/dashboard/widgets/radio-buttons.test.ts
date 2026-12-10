import {describe, expect, it} from 'vitest'

import {activeRadioIndex, radioButtons, radioColors, radioSize} from './radio-buttons'

describe('RadioButtons', () => {
    it('defaults to two buttons with value 0', () => {
        expect(radioButtons(undefined)).toEqual([{value: 0, label: '', color: ''}, {value: 0, label: '', color: ''}])
        expect(radioButtons({values: []})).toHaveLength(2)
    })

    it('reads the parallel arrays, filling in missing labels and colors', () => {
        const buttons = radioButtons({values: [1, 2, 3], labels: ['a', 'b'], colors: ['@red-color']})
        expect(buttons).toEqual([
            {value: 1, label: 'a', color: '@red-color'},
            {value: 2, label: 'b', color: ''},
            {value: 3, label: '', color: ''}
        ])
    })

    it('finds the active button', () => {
        const buttons = radioButtons({values: [1, 2, 3]})
        expect(activeRadioIndex(buttons, 2)).toBe(1)
        expect(activeRadioIndex(buttons, 9)).toBe(-1)
        expect(activeRadioIndex(buttons, null)).toBe(-1)
    })

    it('uses the shared active color unless colors are separate', () => {
        const button = {value: 1, label: '', color: '@red-color'}
        expect(radioColors({}, button)).toEqual({normal: null, active: '@cyan-color'})
        expect(radioColors({normalColor: '@gray-color'}, button).normal).toBeNull()
        expect(radioColors({normalColor: '@white-color', activeColor: '@green-color'}, button))
            .toEqual({normal: '@white-color', active: '@green-color'})
        expect(radioColors({separateColors: true}, button).active).toBe('@red-color')
    })

    it('sizes by button count and direction', () => {
        expect(radioSize({values: [1, 2, 3]})).toEqual({width: 3, height: 1})
        expect(radioSize({values: [1, 2, 3], vertical: true})).toEqual({width: 1, height: 3})
        expect(radioSize(undefined)).toEqual({width: 2, height: 1})
        expect(radioSize({values: [1, 2, 3], buttonSize: 2})).toEqual({width: 6, height: 2})
        expect(radioSize({values: [1, 2, 3], buttonSize: 2, vertical: true})).toEqual({width: 2, height: 6})
    })
})
