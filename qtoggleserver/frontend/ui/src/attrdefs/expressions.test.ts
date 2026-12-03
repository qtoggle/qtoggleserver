import {describe, expect, it} from 'vitest'

import {APIError} from '@/api/errors'

import {invalidFieldError, isExpressionField} from './expressions'

const error = (params: Record<string, unknown>): APIError => new APIError('invalid-field', 400, 'pretty', params)

describe('isExpressionField', () => {
    it('knows the expression attributes', () => {
        for (const name of ['expression', 'device_expression', 'device_device_expression', 'transform_read',
            'transform_write']) {
            expect(isExpressionField(name)).toBe(true)
        }
        for (const name of ['display_name', 'expressions', 'my_expression']) {
            expect(isExpressionField(name)).toBe(false)
        }
    })
})

describe('invalidFieldError', () => {
    it('is null for other errors', () => {
        expect(invalidFieldError(new Error('x'))).toBeNull()
        expect(invalidFieldError(new APIError('other', 400, 'x', {field: 'a'}))).toBeNull()
        expect(invalidFieldError(error({}))).toBeNull()
    })

    it('gives a plain message for an ordinary field', () => {
        expect(invalidFieldError(error({field: 'display_name'})))
            .toEqual({field: 'display_name', message: 'Invalid value.'})
    })

    it('explains an expression problem', () => {
        const result = invalidFieldError(error({
            field: 'expression', details: {reason: 'unknown-function', token: 'FOO'}
        }))
        expect(result).toEqual({field: 'expression', message: 'Unknown function "FOO".'})
        const details = {reason: 'unexpected-character', token: '#', pos: 3}
        expect(invalidFieldError(error({field: 'transform_read', details}))?.message)
            .toBe('Unexpected character "#" at position 3.')
    })

    it('falls back for an unknown reason, or details on another field', () => {
        const message = (params: Record<string, unknown>): string | undefined => (
            invalidFieldError(error(params))?.message
        )
        expect(message({field: 'expression', details: {reason: 'nope'}})).toBe('Invalid value.')
        expect(message({field: 'unit', details: {reason: 'empty'}})).toBe('Invalid value.')
    })
})
