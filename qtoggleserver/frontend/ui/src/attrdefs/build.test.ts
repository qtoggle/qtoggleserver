import {describe, expect, it} from 'vitest'

import {
    attrLabel, choiceItems, combineAttrdefs, fieldKind, groupDescription, groupTitle, orderedAttrdefs, ownAttrdefs,
    sliderTicks, validateAttr, valueToUI
} from './build'
import type {Attrdef} from './types'

describe('combineAttrdefs', () => {
    it('merges the second set over the first and leaves the inputs alone', () => {
        const a = {x: {display_name: 'X', modifiable: false}, y: {type: 'string' as const}}
        const b = {x: {modifiable: true}, z: {type: 'number' as const}}
        const combined = combineAttrdefs(a, b)
        expect(combined).toEqual({x: {display_name: 'X', modifiable: true}, y: {type: 'string'}, z: {type: 'number'}})
        expect(a.x.modifiable).toBe(false)
        combined.y!.group = 'x'
        expect(a.y).toEqual({type: 'string'})
    })
})

describe('ownAttrdefs', () => {
    it('gives the definitions the device sends', () => {
        const defs = {a: {display_name: 'A', group: 'Details', order: 280}}
        expect(ownAttrdefs(defs)).toEqual(defs)
    })

    it('keeps a pattern the device sends, which validation then uses', () => {
        const def = ownAttrdefs({a: {type: 'string', modifiable: true, pattern: '^[a-z]+$'}}).a!
        expect(validateAttr(def, 'abc')).toBeNull()
        expect(validateAttr(def, 'ABC')).not.toBeNull()
    })

    it('skips definitions that are not objects', () => {
        expect(ownAttrdefs({a: null, b: 'x', c: {type: 'boolean'}})).toEqual({c: {type: 'boolean'}})
    })

    it('gives no definitions for a missing or bad value', () => {
        expect(ownAttrdefs(undefined)).toEqual({})
        expect(ownAttrdefs('x')).toEqual({})
    })
})

describe('groupTitle', () => {
    it('uses the title of a known group, whatever the case', () => {
        expect(groupTitle('network')).toBe('Network')
        expect(groupTitle(' HISTORY ')).toBe('History')
    })

    it('capitalizes each word of other groups and keeps the rest as written', () => {
        expect(groupTitle('power saving')).toBe('Power Saving')
        expect(groupTitle('zigbee IEEE info')).toBe('Zigbee IEEE Info')
    })
})

describe('groupDescription', () => {
    it('describes known groups only', () => {
        expect(groupDescription('Security')).toMatch(/passwords/)
        expect(groupDescription('Power Saving')).toBeUndefined()
    })
})

describe('orderedAttrdefs', () => {
    const names = (defs: Record<string, Attrdef>): string[] => orderedAttrdefs(defs).map(e => e.name)

    it('sorts by order, then by label, and puts attributes without an order last', () => {
        expect(names({
            c: {group: 'G', order: 1}, b: {group: 'G', order: 2, display_name: 'A'},
            a: {group: 'G', order: 2, display_name: 'B'},
            z: {group: 'G'}
        })).toEqual(['c', 'b', 'a', 'z'])
    })

    it('places each group at the lowest order among its attributes', () => {
        expect(names({
            g1: {group: 'General', order: 100}, n1: {group: 'Network', order: 400}, n2: {group: 'Network', order: 410},
            z1: {group: 'Zigbee', order: 150}, h1: {group: 'History', order: 600}, n0: {group: 'network', order: 90}
        })).toEqual(['n0', 'n1', 'n2', 'g1', 'z1', 'h1'])
    })

    it('matches group names without regard to case', () => {
        const entries = orderedAttrdefs({a: {group: 'Network', order: 1}, b: {group: 'NETWORK', order: 3},
            c: {group: 'Time', order: 2}})
        expect(entries.map(e => e.name)).toEqual(['a', 'b', 'c'])
    })

    it('puts groups without orders after the others, and the Other group last', () => {
        const entries = orderedAttrdefs({
            o: {order: 1}, u: {group: 'Unordered'}, g: {group: 'General', order: 500}, x: {group: 'other', order: 2}
        })
        expect(entries.map(e => e.name)).toEqual(['g', 'u', 'o', 'x'])
        expect(entries[2]!.def.group).toBe('Other')
    })

    it('lets a device move a standard attribute to another group', () => {
        const defs = combineAttrdefs({a: {group: 'General', order: 100}, b: {group: 'General', order: 110}},
            {b: {group: 'Network', order: 405}})
        expect(orderedAttrdefs(defs).map(e => [e.name, e.def.group])).toEqual([['a', 'General'], ['b', 'Network']])
    })

    it('does not change the given definitions', () => {
        const defs = {b: {}}
        orderedAttrdefs(defs)
        expect(defs).toEqual({b: {}})
    })
})

describe('fieldKind', () => {
    it('uses a combo for choices that allow a custom value', () => {
        expect(fieldKind({choices: [{value: 'a'}], allowCustom: true})).toBe('combo')
        expect(fieldKind({allowCustom: true})).toBe('text')
    })

    it('picks the kind from the type and the rest', () => {
        expect(fieldKind({type: 'boolean'})).toBe('checkbox')
        expect(fieldKind({type: 'string'})).toBe('text')
        expect(fieldKind({type: 'string', choices: [{value: 'a'}]})).toBe('select')
        expect(fieldKind({type: 'flags'})).toBe('flags')
        expect(fieldKind({type: 'string', widget: 'textarea'})).toBe('textarea')
        expect(fieldKind({type: 'string', widget: 'password'})).toBe('password')
        expect(fieldKind({type: 'number', widget: 'slider'})).toBe('slider')
    })

    it('makes a slider of a modifiable number with at most 101 steps', () => {
        expect(fieldKind({type: 'number', modifiable: true, min: 0, max: 100, integer: true})).toBe('slider')
        expect(fieldKind({type: 'number', modifiable: true, min: 0, max: 101, integer: true})).toBe('number')
        expect(fieldKind({type: 'number', modifiable: true, min: 0, max: 1})).toBe('slider')
        expect(fieldKind({type: 'number', modifiable: true, min: 0, max: 2})).toBe('number')
        expect(fieldKind({type: 'number', modifiable: true, min: 0, max: 10, step: 0.5})).toBe('slider')
    })

    it('keeps other numbers as number fields', () => {
        expect(fieldKind({type: 'number', modifiable: false, min: 0, max: 10, integer: true})).toBe('number')
        expect(fieldKind({type: 'number', modifiable: true, min: 0, integer: true})).toBe('number')
        expect(fieldKind({type: 'number', modifiable: true})).toBe('number')
    })
})

describe('sliderTicks', () => {
    it('steps from min to max without float noise', () => {
        const values = sliderTicks({type: 'number', min: 0, max: 1, step: 0.1}).map(t => t.value)
        expect(values).toEqual([0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1])
    })

    it('uses the given ticks', () => {
        const ticks = [{value: 0, label: 'off'}, {value: 5, label: '5'}]
        expect(sliderTicks({ticks})).toBe(ticks)
    })
})

describe('validateAttr', () => {
    it('checks integers', () => {
        const def: Attrdef = {type: 'number', integer: true}
        expect(validateAttr(def, 3)).toBeNull()
        expect(validateAttr(def, 3.5)).toBe('Value must be a valid integer number.')
        expect(validateAttr(def, '3')).toBeNull()
        expect(validateAttr(def, '3.5')).toBe('Value must be a valid integer number.')
    })

    it('checks the range of numbers', () => {
        const def: Attrdef = {type: 'number', min: -1, max: 10}
        expect(validateAttr(def, -1)).toBeNull()
        expect(validateAttr(def, '10')).toBeNull()
        expect(validateAttr(def, -2)).toBe('Value must be at least -1.')
        expect(validateAttr(def, '10.5')).toBe('Value must be at most 10.')
        expect(validateAttr({type: 'number', min: 0}, 1e9)).toBeNull()
    })

    it('checks real numbers', () => {
        expect(validateAttr({type: 'number'}, 3.5)).toBeNull()
        expect(validateAttr({type: 'number'}, '-3.5')).toBeNull()
        expect(validateAttr({type: 'number'}, 'abc')).toBe('Value must be a valid real number.')
        expect(validateAttr({type: 'number'}, Number.NaN)).toBe('Value must be a valid real number.')
    })

    it('wants a number, even when not required', () => {
        expect(validateAttr({type: 'number'}, null)).toBe('This field is required.')
        expect(validateAttr({type: 'number'}, '')).toBe('This field is required.')
    })

    it('wants required text', () => {
        expect(validateAttr({type: 'string', required: true}, '')).toBe('This field is required.')
        expect(validateAttr({type: 'string'}, '')).toBeNull()
    })

    it('wants min plus a multiple of the step', () => {
        const def: Attrdef = {type: 'number', min: 1, step: 0.1}
        expect(validateAttr(def, 1.3)).toBeNull()
        expect(validateAttr(def, 1.35)).toBe('Value must be 1 + a multiple of 0.1.')
        expect(validateAttr({type: 'number', min: 1, step: 2}, 4)).toBe('Value must be 1 + a multiple of 2.')
        expect(validateAttr({type: 'number', step: 2}, 3)).toBeNull()
    })

    it('checks text length', () => {
        const def: Attrdef = {type: 'string', min: 2, max: 3}
        expect(validateAttr(def, 'ab')).toBeNull()
        expect(validateAttr(def, 'a')).toBe('Enter a text of at least 2 characters.')
        expect(validateAttr(def, 'abcd')).toBe('Enter a text of at most 3 characters.')
    })

    it('lets any text through a pattern that is not a valid regular expression', () => {
        expect(validateAttr({type: 'string', pattern: '(['}, 'b')).toBeNull()
    })

    it('checks the pattern and the custom validator', () => {
        expect(validateAttr({type: 'string', pattern: '^a+$'}, 'b')).toBe('Value has an invalid format.')
        expect(validateAttr({type: 'string', pattern: '^a+$'}, '')).toBeNull()
        const def: Attrdef = {type: 'string', validate: (v, all) => (v === all.other ? 'same' : null)}
        expect(validateAttr(def, 'x', {other: 'x'})).toBe('same')
        expect(validateAttr(def, 'y', {other: 'x'})).toBeNull()
    })

    it('does not check select and checkbox values', () => {
        expect(validateAttr({type: 'number', choices: [{value: 1}]}, 'junk')).toBeNull()
        expect(validateAttr({type: 'boolean'}, true)).toBeNull()
    })
})

describe('attrLabel', () => {
    it('prefers the display name and else title-cases the name', () => {
        expect(attrLabel('x', {display_name: 'Shown'})).toBe('Shown')
        expect(attrLabel('write_retry-count', {})).toBe('Write Retry Count')
    })
})

describe('choiceItems', () => {
    it('labels choices and accepts older plain values', () => {
        const def = {choices: [{value: 'a', display_name: 'A!'}, {value: 'two_words'}, 7 as never]}
        expect(choiceItems(def)).toEqual([
            {label: 'A!', value: 'a'}, {label: 'Two Words', value: 'two_words'}, {label: '7', value: 7}
        ])
    })
})

describe('valueToUI', () => {
    it('fills in an empty value for the kind', () => {
        expect(valueToUI({type: 'boolean'}, undefined)).toBe(false)
        expect(valueToUI({type: 'string'}, undefined)).toBe('')
        expect(valueToUI({type: 'number'}, undefined)).toBeNull()
        expect(valueToUI({type: 'flags'}, undefined)).toEqual([])
    })

    it('uses valueToUI, and null when it throws', () => {
        expect(valueToUI({type: 'number', valueToUI: v => (v as number) * 2}, 2)).toBe(4)
        const failing: Attrdef = {type: 'string', valueToUI: () => {
            throw new Error('x')
        }}
        const log = console.error
        console.error = () => undefined
        try {
            expect(valueToUI(failing, 'a')).toBe('')
        }
        finally {
            console.error = log
        }
    })
})
