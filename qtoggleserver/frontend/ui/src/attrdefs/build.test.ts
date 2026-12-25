import {describe, expect, it} from 'vitest'

import {
    attrLabel, choiceItems, combineAttrdefs, fieldErrors, fieldKind, groupDescription, groupTitle, hasOwnNull,
    innerDef, notSetLabel, orderedAttrdefs, ownAttrdefs, simpleText, sliderTicks, validateAttr, valueFromUI, valueToUI,
    variantLabel, variantOf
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

    it('skips definitions of an unknown type, at any depth', () => {
        const known = {
            a: {type: 'list', items: {type: 'object', properties: {x: {type: 'number'}}}},
            b: {type: 'object', values: {type: 'boolean'}, keys: {type: 'string'}},
            c: {group: 'Details'},
            m: {type: 'union', variants: [{type: 'number'}, {type: 'list', items: {type: 'string'}}]}
        }
        const unknown = {
            d: {type: 'union', variants: [{type: 'number'}, {type: 'other'}]},
            e: {type: 'list', items: {type: 'union', variants: []}},
            f: {type: 'object', properties: {x: {type: 'string'}, y: {type: 'other'}}},
            g: {type: 'object', values: {type: 'other'}},
            h: {type: 'list'},
            i: {type: 'object'},
            j: {type: 'list', items: {display_name: 'No type'}},
            k: {type: 'flags'}
        }
        expect(ownAttrdefs({...known, ...unknown})).toEqual(known)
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
        expect(fieldKind({type: 'string', allowCustom: true})).toBe('text')
    })

    it('picks the kind from the type and the rest', () => {
        expect(fieldKind({type: 'boolean'})).toBe('checkbox')
        expect(fieldKind({type: 'string'})).toBe('text')
        expect(fieldKind({type: 'string', choices: [{value: 'a'}]})).toBe('select')
    })

    it('picks the kind of lists and objects from what they hold', () => {
        const object: Attrdef = {type: 'object', properties: {a: {type: 'string'}}}
        expect(fieldKind({type: 'list', items: {type: 'string'}})).toBe('list')
        expect(fieldKind({type: 'list', items: {type: 'string', choices: [{value: 'a'}]}})).toBe('multiselect')
        expect(fieldKind({type: 'list', items: object})).toBe('entries')
        expect(fieldKind(object)).toBe('group')
        expect(fieldKind({type: 'object', values: {type: 'string'}})).toBe('map')
        expect(fieldKind({type: 'object', values: object})).toBe('entries')
    })

    it('gives numbers inside lists and objects no slider', () => {
        const def: Attrdef = {type: 'number', integer: true, min: 0, max: 10}
        expect(fieldKind({...def, modifiable: true})).toBe('slider')
        expect(fieldKind(innerDef(def, true))).toBe('number')
        expect(fieldKind(innerDef({...def, choices: [{value: 1}]}, true))).toBe('select')
    })

    it('picks other kinds from the widget', () => {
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

    it('wants a text when it has a minimum length', () => {
        expect(validateAttr({type: 'string', min: 1}, '')).toBe('This field is required.')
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

describe('fieldErrors', () => {
    const list = (items: Attrdef, rest: Attrdef = {}): Attrdef => ({type: 'list', items, ...rest})
    const inside = (def: Attrdef, value: unknown) => fieldErrors(def, value)?.inside

    it('gives the error of a simple value', () => {
        expect(fieldErrors({type: 'number', max: 5}, 6)).toEqual({message: 'Value must be at most 5.'})
        expect(fieldErrors({type: 'number', max: 5}, 5)).toBeNull()
    })

    it('checks the number of items of a list', () => {
        const def = list({type: 'string'}, {min: 1, max: 2})
        expect(fieldErrors(def, ['a'])).toBeNull()
        expect(fieldErrors(def, [])).toEqual({message: 'Number of items must be at least 1.'})
        expect(fieldErrors(def, ['a', 'b', 'c'])).toEqual({message: 'Number of items must be at most 2.'})
    })

    it('finds repeated items only when they must be unique', () => {
        const items: Attrdef = {type: 'object', properties: {a: {type: 'number'}, b: {type: 'number'}}}
        const value = [{a: 1, b: 2}, {a: 1}, {b: 2, a: 1}]
        expect(fieldErrors(list(items), value)).toBeNull()
        expect(inside(list(items, {unique: true}), value)).toEqual({2: {message: 'Same as item 1.'}})
    })

    it('checks simple items by the same rules as the server', () => {
        const error = (items: Attrdef, value: unknown) => inside(list(items), [value])?.[0]?.message
        expect(error({type: 'number'}, 1.5)).toBeUndefined()
        expect(error({type: 'number'}, null)).toBe('This field is required.')
        expect(error({type: 'number', integer: true}, 1.5)).toBe('Value must be a valid integer number.')
        expect(error({type: 'boolean'}, false)).toBeUndefined()
        expect(error({type: 'string'}, '')).toBeUndefined()
        expect(error({type: 'string', min: 1}, '')).toBe('This field is required.')
        expect(error({type: 'string', pattern: '^a+$'}, '')).toBe('Value has an invalid format.')
        expect(error({type: 'string', choices: [{value: 'a'}]}, 'a')).toBeUndefined()
        expect(error({type: 'string', choices: [{value: 'a'}]}, 'c')).toBe('Value is not among the available choices.')
        expect(error({type: 'string', choices: [{value: 'a'}], allowCustom: true}, 'c')).toBeUndefined()
    })

    it('wants the required properties of an object', () => {
        const def: Attrdef = {type: 'object', properties: {
            value: {type: 'number', required: true}, name: {type: 'string', max: 4}
        }}
        expect(fieldErrors(def, {value: 1})).toBeNull()
        expect(inside(def, {name: 'Three'})).toEqual({
            value: {message: 'This field is required.'}, name: {message: 'Enter a text of at most 4 characters.'}
        })
    })

    it('checks the keys and values of an object with free keys', () => {
        const def: Attrdef = {type: 'object', values: {type: 'number'}, keys: {type: 'string', max: 5}, max: 3}
        const entry = (key: string, value: unknown = 1) => ({key, value})
        const keyError = (...keys: string[]) => (
            inside(def, keys.map(key => entry(key)))?.[keys.length - 1]?.inside?.key?.message
        )
        expect(fieldErrors(def, [entry('a.b-1')])).toBeNull()
        expect(keyError('')).toBe('This field is required.')
        expect(keyError('1')).toBeUndefined()
        expect(keyError('0x*')).toBeUndefined()
        expect(keyError('a', 'a')).toBe('This name is already used.')
        expect(keyError('toolong')).toBe('Enter a text of at most 5 characters.')
        expect(inside(def, [entry('a', null)])).toEqual({0: {inside: {value: {message: 'This field is required.'}}}})
        expect(fieldErrors(def, ['a', 'b', 'c', 'd'].map(key => entry(key)))?.message)
            .toBe('Number of items must be at most 3.')
    })

    it('says where an error deep inside is', () => {
        const def = list({type: 'object', properties: {tags: list({type: 'string', max: 1})}})
        expect(fieldErrors(def, [{}, {tags: ['a', 'bc']}])).toEqual({
            inside: {1: {inside: {tags: {inside: {1: {message: 'Enter a text of at most 1 characters.'}}}}}}
        })
    })
})

describe('values without a type', () => {
    it('are edited as JSON, unless the definition says how', () => {
        expect(fieldKind({})).toBe('json')
        expect(fieldKind({sensitive: true})).toBe('password')
        expect(fieldKind({choices: [{value: 'a'}]})).toBe('select')
        expect(fieldKind({widget: 'text'})).toBe('text')
    })

    it('must be valid JSON', () => {
        expect(fieldErrors({}, '{"a": 1}')).toBeNull()
        expect(fieldErrors({}, 'null')).toBeNull()
        expect(fieldErrors({}, '{')).toEqual({message: 'Enter valid JSON.'})
        expect(fieldErrors({}, '')).toEqual({message: 'This field is required.'})
        const def: Attrdef = {type: 'object', properties: {body: {}}}
        expect(fieldErrors(def, {body: '['})).toEqual({inside: {body: {message: 'Enter valid JSON.'}}})
        expect(fieldErrors(def, {})).toBeNull()
    })

    it('turn into text and back', () => {
        expect(valueToUI({}, {a: 1})).toBe('{\n    "a": 1\n}')
        expect(valueFromUI({}, '{"a": 1}')).toEqual({a: 1})
        expect(variantLabel({})).toBe('JSON')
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

describe('unions', () => {
    const ADDRESS: Attrdef = {type: 'union', variants: [
        {type: 'number', integer: true, min: 0, max: 9}, {type: 'string', pattern: '^0x[0-9a-f]+$'}
    ]}
    const SCALAR: Attrdef = {type: 'union', variants: [{type: 'boolean'}, {type: 'number'}, {type: 'string'}]}
    const FILTER: Attrdef = {type: 'object', values: {type: 'union', variants: [
        ...SCALAR.variants!, {type: 'list', items: SCALAR}
    ]}}

    it('take a value as the first variant that it matches, or the first of its type', () => {
        expect(variantOf(ADDRESS, 5)).toBe(0)
        expect(variantOf(ADDRESS, '0x1')).toBe(1)
        expect(variantOf(ADDRESS, 'bad')).toBe(1)
        expect(variantOf(ADDRESS, true)).toBe(0)
        const overlapping: Attrdef = {type: 'union', variants: [
            {type: 'string', max: 2}, {type: 'string'},
            {type: 'object', properties: {a: {type: 'number'}}}, {type: 'object', values: {type: 'number'}}
        ]}
        expect(['ab', 'abc', {a: 1}, {b: 1}].map(value => variantOf(overlapping, value))).toEqual([0, 1, 2, 3])
    })

    it('turn into the variant with its value, and back, at any depth', () => {
        const value = {enabled: true, id: ['a', 5], unit: 'V'}
        const ui = valueToUI(FILTER, value)
        expect(ui).toEqual([
            {key: 'enabled', value: {variant: 0, value: true}},
            {key: 'id', value: {variant: 3, value: [{variant: 2, value: 'a'}, {variant: 1, value: 5}]}},
            {key: 'unit', value: {variant: 2, value: 'V'}}
        ])
        expect(valueFromUI(FILTER, ui)).toEqual(value)
        expect(valueToUI({...ADDRESS, nullable: true}, null)).toBeNull()
    })

    it('show the errors of the picked variant only', () => {
        expect(fieldErrors(ADDRESS, {variant: 0, value: 10})?.message).toBe('Value must be at most 9.')
        expect(fieldErrors(ADDRESS, {variant: 1, value: '0x'})?.message).toBe('Value has an invalid format.')
        expect(fieldErrors(ADDRESS, {variant: 1, value: '0x1'})).toBeNull()
        const errors = fieldErrors(FILTER, [{key: 'a', value: {variant: 3, value: [{variant: 1, value: null}]}}])
        expect(errors?.inside?.[0]?.inside?.value?.inside?.[0]?.message).toBe('This field is required.')
    })

    it('hide a sensitive value in the variant that holds texts', () => {
        const def: Attrdef = {...ADDRESS, sensitive: true}
        const ui = valueToUI(def, 'set')
        expect(ui).toEqual({variant: 1, value: '*****'})
        expect(fieldErrors(def, ui)).toBeNull()
        const object: Attrdef = {type: 'object', properties: {key: def}}
        expect(valueFromUI(object, valueToUI(object, {key: 'set'}))).toEqual({})
    })

    it('fit in rows unless a variant is a list or an object', () => {
        expect(fieldKind({type: 'list', items: SCALAR})).toBe('list')
        expect(fieldKind({type: 'object', values: SCALAR})).toBe('map')
        expect(fieldKind(FILTER)).toBe('entries')
    })

    it('have readable values and variants', () => {
        expect(simpleText(SCALAR, {variant: 0, value: false})).toBe('No')
        expect(simpleText(SCALAR, 5)).toBe('5')
        expect(SCALAR.variants!.map(variantLabel)).toEqual(['Yes/No', 'Number', 'Text'])
        expect(variantLabel({type: 'number', display_name: 'Seconds'})).toBe('Seconds')
        expect(notSetLabel({...SCALAR, default: true})).toBe('Default (Yes)')
    })
})

describe('exclude', () => {
    it('refuses the excluded values, at any depth', () => {
        const def: Attrdef = {type: 'string', exclude: ['add']}
        expect(validateAttr(def, 'add')).toBe('This value is not allowed.')
        expect(validateAttr(def, 'added')).toBeNull()
        expect(validateAttr({type: 'number', exclude: [0]}, 0)).not.toBeNull()
        const map: Attrdef = {type: 'object', keys: def, values: {type: 'number', exclude: [0]}}
        expect(fieldErrors(map, [{key: 'a', value: 1}])).toBeNull()
        expect(fieldErrors(map, [{key: 'add', value: 1}])).not.toBeNull()
        expect(fieldErrors(map, [{key: 'a', value: 0}])).not.toBeNull()
    })
})

describe('sensitive', () => {
    it('accepts a mask, which stands for a value that is already set', () => {
        const def: Attrdef = {type: 'string', min: 8, sensitive: true}
        expect(fieldErrors(def, '*****')).toBeNull()
        expect(fieldErrors(def, 'short')).not.toBeNull()
        expect(fieldErrors({type: 'object', properties: {key: def}}, {key: '*****'})).toBeNull()
        expect(fieldErrors({...def, sensitive: false}, '*****')).not.toBeNull()
    })
})

describe('nullable and default', () => {
    it('accept null instead of any other rule, only where it is allowed', () => {
        const number: Attrdef = {type: 'number', min: 1}
        expect(fieldErrors(number, null)).not.toBeNull()
        expect(fieldErrors({...number, nullable: true}, null)).toBeNull()
        expect(fieldErrors({...number, nullable: true}, 0)).not.toBeNull()
        const object = (nullable: boolean): Attrdef => ({type: 'object', properties: {
            a: {type: 'string', choices: [{value: 'x'}], required: true, nullable}
        }})
        expect(fieldErrors(object(true), {a: null})).toBeNull()
        expect(fieldErrors(object(true), {})).not.toBeNull()
        expect(fieldErrors(object(false), {a: null})).not.toBeNull()
    })

    it('gives nullable numbers no slider', () => {
        const def: Attrdef = {type: 'number', modifiable: true, integer: true, min: 0, max: 5}
        expect(fieldKind(def)).toBe('slider')
        expect(fieldKind({...def, nullable: true})).toBe('number')
    })

    it('keep a null attribute as null', () => {
        expect(valueToUI({type: 'boolean', nullable: true}, null)).toBeNull()
        expect(valueToUI({type: 'list', items: {type: 'string'}, nullable: true}, null)).toBeNull()
    })

    it('name the default of an empty field', () => {
        const choices = [{value: 'a', display_name: 'First'}]
        expect(notSetLabel({type: 'number', default: 0})).toBe('Default (0)')
        expect(notSetLabel({type: 'boolean', default: false})).toBe('Default (No)')
        expect(notSetLabel({type: 'string', choices, default: 'a'})).toBe('Default (First)')
        expect(notSetLabel({type: 'list', items: {choices}, default: ['a', 'b']})).toBe('Default (First, b)')
        for (const value of [undefined, null, '', [], {a: 1}, [{a: 1}]]) {
            expect(notSetLabel({default: value})).toBe('Not Set')
        }
    })

    it('need a separate null only for an optional value with another default', () => {
        expect(hasOwnNull({nullable: true, default: 10}, true)).toBe(true)
        expect(hasOwnNull({nullable: true, default: 10}, false)).toBe(false)
        expect(hasOwnNull({nullable: true, default: null}, true)).toBe(false)
        expect(hasOwnNull({nullable: true}, true)).toBe(false)
        expect(hasOwnNull({default: 10}, true)).toBe(false)
    })
})
