import {describe, expect, it} from 'vitest'

import {fieldErrors} from './build'
import {nestedToUI} from './nested'
import {fieldProblems, shapeProblem} from './problems'
import type {Attrdef} from './types'

const DEF: Attrdef = {type: 'object', properties: {
    address: {type: 'union', variants: [{type: 'number', min: 0}, {type: 'string'}]},
    codes: {type: 'list', items: {type: 'number', max: 5}},
    read: {type: 'object', nullable: true, properties: {url: {type: 'string', min: 1, required: true}, body: {}}},
    values: {type: 'object', keys: {type: 'string', pattern: '^[a-z]+$'}, values: {
        type: 'union', variants: [{type: 'boolean'}, {type: 'list', items: {type: 'number'}}]
    }}
}}

describe('shapeProblem', () => {
    it('accepts what the fields can show, even with wrong values', () => {
        const value = {address: -1, codes: [9], read: {url: '', body: {x: [1]}}, values: {A: true, b: [1]}}
        expect(shapeProblem(DEF, value, 'p')).toBeNull()
        expect(shapeProblem(DEF, {address: '0x1', read: null}, 'p')).toBeNull()
    })

    it('finds hidden secrets only where nothing is saved', () => {
        const secret: Attrdef = {type: 'string', sensitive: true}
        const def: Attrdef = {type: 'object', properties: {
            name: {type: 'string'}, auth: {type: 'object', properties: {token: secret}}
        }}
        const value = {name: 'set', auth: {token: 'set'}}
        expect(shapeProblem(def, value, 'p')).toBeNull()
        expect(shapeProblem(def, value, 'p', 'set')).toMatchObject({path: 'p.auth.token'})
        expect(shapeProblem(def, {...value, auth: {token: 'typed'}}, 'p', 'set')).toBeNull()
    })

    it('finds unknown keys and wrong types, at any depth', () => {
        expect(shapeProblem(DEF, {read: {ulr: 'x'}}, 'p')).toMatchObject({path: 'p.read.ulr'})
        expect(shapeProblem(DEF, {toString: 1}, 'p')).toMatchObject({path: 'p.toString'})
        expect(shapeProblem(DEF, {codes: [1, 'x']}, 'p'))
            .toEqual({path: 'p.codes[1]', message: 'This must be a number.'})
        expect(shapeProblem(DEF, {codes: null}, 'p')).toEqual({path: 'p.codes', message: 'This must be a list.'})
        expect(shapeProblem(DEF, [], 'p')).toEqual({path: 'p', message: 'This must be an object.'})
    })

    it('says which part of a union is wrong', () => {
        expect(shapeProblem(DEF, {address: true}, 'p'))
            .toEqual({path: 'p.address', message: 'This must be of another type.'})
        expect(shapeProblem(DEF, {values: {a: ['x']}}, 'p')).toMatchObject({path: 'p.values.a[0]'})
    })
})

describe('fieldProblems', () => {
    it('gives the path of each error', () => {
        const ui = nestedToUI(DEF, {address: -1, codes: [1, 9], read: {}, values: {A: true}})
        expect(fieldProblems(DEF, ui, fieldErrors(DEF, ui), 'p').map(({path}) => path))
            .toEqual(['p.address', 'p.codes[1]', 'p.read.url', 'p.values.A'])
        expect(fieldProblems(DEF, {}, null, 'p')).toEqual([])
    })
})
