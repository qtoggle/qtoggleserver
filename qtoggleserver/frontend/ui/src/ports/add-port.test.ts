import {describe, expect, it} from 'vitest'

import type {SlaveDevice} from '@/api/types'
import {strings} from '@/strings'

import {newPortBody, stepVisible, validateId} from './add-port'

const SLAVES = {s1: {name: 's1'} as SlaveDevice}

describe('validateId', () => {
    it('accepts the ids the server accepts', () => {
        for (const id of ['a', '_a', 'a-b.c_1', 'a'.repeat(256)]) {
            expect(validateId(id, true, {})).toBeNull()
        }
        for (const id of ['', '1a', '-a', '.a', 'a b', 'a/b', 'a'.repeat(257)]) {
            expect(validateId(id, true, {})).toBe(strings.ports.add.invalidId)
        }
    })

    it('refuses reserved ids', () => {
        expect(validateId('value', true, {})).toBe('This identifier is reserved.')
        expect(validateId('add', false, {})).toBe('This identifier is reserved.')
        expect(validateId('lamp.value', true, {})).toBeNull()
    })

    it('reserves a slave\'s prefix on the main device only', () => {
        expect(validateId('s1.x', true, SLAVES)).toBe('This identifier is reserved for the ports of device "s1".')
        expect(validateId('s1.x', false, SLAVES)).toBeNull()
        expect(validateId('s2.x', true, SLAVES)).toBeNull()
        expect(validateId('s1', true, SLAVES)).toBeNull()
    })
})

describe('newPortBody', () => {
    it('sends only the id and type for a boolean', () => {
        expect(newPortBody({id: 'a', type: 'boolean', min: 1, integer: true})).toEqual({id: 'a', type: 'boolean'})
    })

    it('sends the filled number fields', () => {
        expect(newPortBody({id: 'n', type: 'number', min: 0, max: 10, integer: true, step: 2}))
            .toEqual({id: 'n', type: 'number', min: 0, max: 10, integer: true, step: 2})
        expect(newPortBody({id: 'n', type: 'number', integer: false}))
            .toEqual({id: 'n', type: 'number', integer: false})
    })

    it('leaves out a step that has no minimum', () => {
        expect(newPortBody({id: 'n', type: 'number', step: 2})).toEqual({id: 'n', type: 'number'})
    })
})

describe('stepVisible', () => {
    it('needs a number with a minimum', () => {
        expect(stepVisible({type: 'number', min: 0})).toBe(true)
        expect(stepVisible({type: 'number', min: null})).toBe(false)
        expect(stepVisible({type: 'boolean', min: 0})).toBe(false)
    })
})
