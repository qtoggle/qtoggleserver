import {describe, expect, it} from 'vitest'

import {nestedFromUI, nestedToUI, newUIValue} from './nested'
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

    it('starts simple values empty', () => {
        expect(newUIValue({type: 'string'})).toBe('')
        expect(newUIValue({type: 'string', choices: [{value: 'a'}]})).toBeNull()
        expect(newUIValue({type: 'number'})).toBeNull()
        expect(newUIValue({type: 'boolean'})).toBe(false)
        expect(newUIValue(PORTS)).toEqual([])
    })
})
