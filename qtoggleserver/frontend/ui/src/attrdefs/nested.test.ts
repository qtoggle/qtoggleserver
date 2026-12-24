import {describe, expect, it} from 'vitest'

import {isLarge, nestedFromUI, nestedToUI, newUIValue} from './nested'
import type {Attrdef} from './types'

const PORTS: Attrdef = {type: 'object', values: {type: 'object', properties: {
    url: {type: 'string', required: true},
    headers: {type: 'object', values: {type: 'string'}},
    codes: {type: 'list', items: {type: 'number'}}
}}}

describe('nestedToUI and nestedFromUI', () => {
    it('turn objects with free keys into entries and back, at any depth', () => {
        const value = {power: {url: 'x', headers: {b: '1', a: '2'}, codes: [1]}, state: {url: 'y'}}
        const ui = [
            {key: 'power', value: {
                url: 'x', headers: [{key: 'b', value: '1'}, {key: 'a', value: '2'}], codes: [1]
            }},
            {key: 'state', value: {url: 'y'}}
        ]
        expect(nestedToUI(PORTS, value)).toEqual(ui)
        expect(nestedFromUI(PORTS, ui)).toEqual(value)
    })

    it('take a missing or malformed value as empty', () => {
        expect(nestedToUI(PORTS, null)).toEqual([])
        expect(nestedToUI(PORTS, {p: {url: 'x', headers: 5, codes: 'z'}}))
            .toEqual([{key: 'p', value: {url: 'x', headers: [], codes: []}}])
        expect(nestedToUI({type: 'list', items: {type: 'string'}}, {})).toEqual([])
    })

    it('mask sensitive texts, and leave out the ones that stay the same', () => {
        const def: Attrdef = {type: 'object', properties: {
            user: {type: 'string'}, password: {type: 'string', sensitive: true}, pin: {type: 'string', sensitive: true}
        }}
        const ui = nestedToUI(def, {user: 'me', password: 'set', pin: ''}) as Record<string, unknown>
        expect(ui).toEqual({user: 'me', password: '*****', pin: ''})
        expect(nestedFromUI(def, ui)).toEqual({user: 'me', pin: ''})
        expect(nestedFromUI(def, {...ui, password: 'new'})).toEqual({user: 'me', password: 'new', pin: ''})
    })

    it('can say that sensitive texts stay the same, at any depth', () => {
        const secret: Attrdef = {type: 'string', sensitive: true}
        const def: Attrdef = {type: 'object', properties: {
            password: secret, pin: secret, auth: {type: 'object', properties: {token: secret}},
            key: {type: 'union', sensitive: true, variants: [{type: 'number'}, {type: 'string'}]}
        }}
        const ui = nestedToUI(def, {password: 'set', pin: '', auth: {token: 'set'}, key: 'set'})
        expect(nestedFromUI(def, ui, 'set')).toEqual({password: 'set', pin: '', auth: {token: 'set'}, key: 'set'})
        expect(nestedFromUI(def, {...ui as object, password: 'new'}, 'set')).toMatchObject({password: 'new'})
    })

    it('turn values without a type into JSON texts and back', () => {
        const def: Attrdef = {type: 'object', properties: {
            body: {}, body2: {}, other: {type: 'union', variants: [{type: 'string'}, {}]}
        }}
        const value = {body: {a: [1, null]}, body2: 'text', other: {b: true}}
        const ui = nestedToUI(def, value)
        expect(ui).toEqual({
            body: '{\n    "a": [\n        1,\n        null\n    ]\n}', body2: '"text"',
            other: {variant: 1, value: '{\n    "b": true\n}'}
        })
        expect(nestedFromUI(def, ui)).toEqual(value)
        expect(nestedToUI(def, {other: 'x'})).toEqual({other: {variant: 0, value: 'x'}})
        expect(newUIValue({})).toBe('')
        expect(isLarge({})).toBe(true)
    })

    it('keep null where it is a value', () => {
        const def: Attrdef = {type: 'object', properties: {
            tags: {type: 'list', items: {type: 'string'}, nullable: true}, more: {type: 'list', items: {type: 'string'}}
        }}
        expect(nestedToUI(def, {tags: null, more: null})).toEqual({tags: null, more: []})
        expect(nestedFromUI(def, {tags: null, more: []})).toEqual({tags: null, more: []})
    })

    it('leave out keys that have no definition', () => {
        expect(nestedToUI(PORTS, {p: {url: 'x', other: 1}})).toEqual([{key: 'p', value: {url: 'x'}}])
    })
})

describe('newUIValue', () => {
    it('starts an object with only what its fields can not show as missing', () => {
        const def: Attrdef = {type: 'object', properties: {
            name: {type: 'string', required: true}, on: {type: 'boolean', required: true}, off: {type: 'boolean'},
            tags: {type: 'list', items: {type: 'string'}, required: true}, more: {type: 'object', properties: {}}
        }}
        expect(newUIValue(def)).toEqual({on: false, tags: []})
    })

    it('starts a union with its first variant', () => {
        const def: Attrdef = {type: 'union', variants: [{type: 'boolean'}, {type: 'string'}]}
        expect(newUIValue(def)).toEqual({variant: 0, value: false})
        expect(newUIValue({type: 'object', properties: {a: {...def, required: true}, b: def}}))
            .toEqual({a: {variant: 0, value: false}})
        expect(newUIValue({...def, nullable: true})).toBeNull()
    })

    it('starts simple values empty', () => {
        expect(newUIValue({type: 'string'})).toBe('')
        expect(newUIValue({type: 'string', choices: [{value: 'a'}]})).toBeNull()
        expect(newUIValue({type: 'number'})).toBeNull()
        expect(newUIValue({type: 'boolean'})).toBe(false)
        expect(newUIValue(PORTS)).toEqual([])
    })

    it('starts nullable simple values and required nullable properties as null', () => {
        const def: Attrdef = {type: 'object', properties: {
            a: {type: 'string', required: true, nullable: true}, b: {type: 'string', nullable: true},
            c: {type: 'object', properties: {}, required: true, nullable: true}
        }}
        expect(newUIValue(def)).toEqual({a: null, c: null})
        expect(newUIValue({type: 'string', nullable: true})).toBeNull()
        expect(newUIValue({...def, nullable: true})).toEqual({a: null, c: null})
    })
})
