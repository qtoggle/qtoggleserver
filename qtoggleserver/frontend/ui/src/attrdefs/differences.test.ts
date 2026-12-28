import {describe, expect, it} from 'vitest'

import {differences, overrideText} from './differences'
import {nestedToUI} from './nested'
import type {Attrdef} from './types'

const REQUEST: Attrdef = {type: 'object', properties: {
    url: {type: 'string', display_name: 'URL'},
    method: {type: 'string', default: 'GET'},
    codes: {type: 'list', items: {type: 'number'}},
    token: {type: 'string', sensitive: true},
    body: {type: 'union', variants: [{type: 'string'}, {type: 'object', values: {type: 'number'}}]}
}}
const PORTS: Attrdef = {type: 'object', values: {type: 'object', properties: {read: REQUEST, write: REQUEST}}}

/** The text for a value and the one of the profile, both as the API gives them. */
function text(def: Attrdef, own: unknown, theirs: unknown): string {
    return overrideText({...def, inherited: {value: nestedToUI(def, theirs)}}, nestedToUI(def, own))
}

describe('differences', () => {
    it('finds each place, at any depth', () => {
        expect(differences(
            PORTS,
            {a: {read: {url: 'x', codes: [1]}}, b: {read: {url: 'x'}}, c: {}},
            {a: {read: {url: 'y', codes: [2]}}, b: {read: {url: 'x'}}, d: {}}
        )).toEqual([['a', 'Read', 'URL'], ['a', 'Read', 'Codes'], ['c'], ['d']])
    })

    it('takes a missing value as its default', () => {
        expect(differences(REQUEST, {method: 'GET'}, {})).toEqual([])
        expect(differences(REQUEST, {method: 'PUT'}, {})).toEqual([['Method']])
    })

    it('looks inside the variant of a union, if both have the same', () => {
        expect(differences(REQUEST, {body: {a: 1}}, {body: {a: 2}})).toEqual([['Body', 'a']])
        expect(differences(REQUEST, {body: {a: 1}}, {body: 'a'})).toEqual([['Body']])
    })

    it('can only tell if one of two hidden secrets is missing', () => {
        expect(differences(REQUEST, {token: 'set'}, {token: 'new'})).toEqual([])
        expect(differences(REQUEST, {token: 'set'}, {token: ''})).toEqual([['Token']])
        expect(differences(REQUEST, {token: 'set'}, {})).toEqual([['Token']])
    })
})

describe('overrideText', () => {
    it('gives the value of the profile, if it is simple and short', () => {
        expect(text({type: 'number'}, 5, 5)).toBe('Same as in the profile')
        expect(text({type: 'number'}, 5, 0)).toBe('Differs from the profile, which has "0"')
        expect(text({type: 'boolean'}, true, false)).toBe('Differs from the profile, which has "No"')
        expect(text({type: 'string'}, 'x', '')).toBe('Differs from the profile')
        expect(text({type: 'string'}, 'x', 'y'.repeat(50))).toBe('Differs from the profile')
        expect(text({type: 'string', nullable: true}, 'x', null)).toBe('Differs from the profile')
        expect(text({type: 'list', items: {type: 'number'}}, [1], [2])).toBe('Differs from the profile')
        expect(text({}, {a: 1}, {a: 2})).toBe('Differs from the profile')
    })

    it('names the first places where an object differs', () => {
        const ports = (url: string) => ({a: {read: {url}, write: {url}}, b: {read: {url}, write: {url}}})
        expect(text(PORTS, ports('x'), ports('y'))).toBe(
            'Differs from the profile in a › Read › URL, a › Write › URL, b › Read › URL and 1 more'
        )
        expect(text(PORTS, ports('x'), {...ports('x'), b: {}})).toBe(
            'Differs from the profile in b › Read, b › Write'
        )
    })

    it('does not claim that hidden secrets are the same', () => {
        expect(text({type: 'string', sensitive: true}, 'set', 'set')).toBe('Overrides the profile')
        expect(text(REQUEST, {url: 'x', token: 'set'}, {url: 'x', token: 'set'})).toBe('Overrides the profile')
        expect(text(REQUEST, {url: 'x', token: 'set'}, {url: 'y', token: 'set'})).toBe(
            'Differs from the profile in URL'
        )
    })

    it('has nothing to compare while the field is empty', () => {
        expect(overrideText({type: 'number', inherited: {value: 5}}, undefined)).toBe('Overrides the profile')
    })
})
