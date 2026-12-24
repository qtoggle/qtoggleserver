import {describe, expect, it} from 'vitest'

import {fieldErrors} from './build'
import {changeAt, entryTitle, followPath} from './entries'
import {nestedFromUI, nestedToUI} from './nested'
import type {Attrdef} from './types'

const STEPS: Attrdef = {type: 'list', items: {type: 'object', properties: {
    wait: {type: 'boolean'}, mode: {type: 'string', choices: [{value: 'x', display_name: 'Mode X'}]},
    count: {type: 'number'}
}}}
const PORTS: Attrdef = {type: 'object', modifiable: true, values: {type: 'object', properties: {
    read: {type: 'object', properties: {url: {type: 'string', required: true, min: 1}, steps: STEPS}}
}}}
const VALUE = nestedToUI(PORTS, {
    power: {},
    state: {read: {url: '', steps: [{count: 1}, {wait: true}]}}
})

function follow(...path: (string | number)[]) {
    const errors = fieldErrors(PORTS, VALUE)

    return followPath({ports: PORTS}, {ports: VALUE}, errors ? {ports: errors} : {}, ['ports', ...path])
}

describe('entryTitle', () => {
    it('is the first text or number of a list item, with the name of its choice', () => {
        const items = [{wait: true, mode: 'x', count: 1}, {mode: '', count: 0}, {wait: true}]
        expect(items.map((_, i) => entryTitle(STEPS, items, i))).toEqual(['Mode X', '0', 'Item 3'])
    })

    it('never shows a sensitive value', () => {
        const def: Attrdef = {type: 'list', items: {type: 'object', properties: {
            token: {type: 'string', sensitive: true}, name: {type: 'string'}
        }}}
        expect(entryTitle(def, [{token: 'typed', name: 'hub'}], 0)).toBe('hub')
        expect(entryTitle(def, [{token: 'typed'}], 0)).toBe('Item 1')
    })

    it('never shows JSON', () => {
        const def: Attrdef = {type: 'list', items: {type: 'object', properties: {body: {}, name: {type: 'string'}}}}
        expect(entryTitle(def, [{body: '{"a": 1}', name: 'x'}], 0)).toBe('x')
    })

    it('is the key of a map entry', () => {
        const entries = [{key: 'a', value: {}}, {key: '', value: {}}]
        expect(entries.map((_, i) => entryTitle(PORTS, entries, i))).toEqual(['a', 'Item 2'])
    })

    it('is the position of an item that is a list', () => {
        expect(entryTitle({type: 'list', items: {type: 'list', items: {type: 'number'}}}, [[5]], 0)).toBe('Item 1')
    })
})

describe('followPath', () => {
    it('gives all the values on the way, with their labels', () => {
        const steps = follow(1, 'read', 'steps', 0)
        expect(steps?.map(step => step.label)).toEqual(['Ports', 'state', 'Read', 'Steps', '1'])
        expect(steps?.map(step => !!step.entry)).toEqual([false, true, false, false, true])
        expect(steps?.at(-1)).toMatchObject({value: {count: 1}, path: ['ports', 1, 'read', 'steps', 0]})
        expect(steps?.every(step => step.def.modifiable)).toBe(true)
    })

    it('gives the errors inside each value', () => {
        expect(follow(1, 'read')?.at(-1)?.errors?.inside).toHaveProperty('url')
        expect(follow(0)?.at(-1)?.errors).toBeUndefined()
    })

    it('gives null for a path that leads nowhere', () => {
        expect(follow(2)).toBeNull()
        expect(follow(0, 'read')).toBeNull()
        expect(follow(1, 'other')).toBeNull()
        expect(followPath({}, {}, {}, ['ports'])).toBeNull()
        expect(followPath({}, {}, {}, [])).toBeNull()
    })
})

describe('unions', () => {
    const DEF: Attrdef = {type: 'object', modifiable: true, values: {type: 'union', variants: [
        {type: 'string'},
        {type: 'list', items: {type: 'object', properties: {id: {type: 'union', variants: [
            {type: 'number'}, {type: 'string'}
        ]}}}}
    ]}}
    const UI = nestedToUI(DEF, {a: 'x', b: [{id: 'one'}]})

    it('are looked through on the way to an entry', () => {
        const steps = followPath({f: DEF}, {f: UI}, {}, ['f', 1, 0])
        expect(steps?.map(step => step.label)).toEqual(['F', 'b', 'one'])
        expect(followPath({f: DEF}, {f: UI}, {}, ['f', 0, 0])).toBeNull()
    })

    it('keep their variant when something inside changes', () => {
        const changed = changeAt(DEF, UI, [1, 0], {value: {id: {variant: 0, value: 5}}})
        expect(nestedFromUI(DEF, changed)).toEqual({a: 'x', b: [{id: 5}]})
    })
})

describe('changeAt', () => {
    it('changes a value deep inside, and leaves the original alone', () => {
        const before = structuredClone(VALUE)
        const changed = changeAt(PORTS, VALUE, [1, 'read', 'steps', 1], {value: {count: 5}})
        expect(changed).toEqual([
            {key: 'power', value: {}},
            {key: 'state', value: {read: {url: '', steps: [{count: 1}, {count: 5}]}}}
        ])
        expect(VALUE).toEqual(before)
    })

    it('changes the key of a map entry, and keeps its value', () => {
        expect(changeAt(PORTS, VALUE, [0], {key: 'on'})).toMatchObject([{key: 'on', value: {}}, {key: 'state'}])
    })
})
