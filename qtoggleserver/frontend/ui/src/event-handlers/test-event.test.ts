import {describe, expect, it} from 'vitest'

import type {DriverProfile, EventHandler, Port} from '@/api/types'

import {testPortIds, testValue} from './test-event'

const handler = (port?: unknown) => ({params: port ? {filter: {port}} : {}}) as unknown as EventHandler
const bool = (value: boolean | null) => ({id: 'b', type: 'boolean', value}) as Port
const num = (value: number | null, extra: Partial<Port> = {}) => ({id: 'n', type: 'number', value, ...extra}) as Port

describe('testPortIds', () => {
    it('gives the ports of the filter, also of the one in the profile', () => {
        expect(testPortIds(handler({id: 'a'}))).toEqual(['a'])
        expect(testPortIds(handler({id: ['a', 'b']}))).toEqual(['a', 'b'])
        expect(testPortIds(handler())).toEqual([])
        expect(testPortIds(handler(), {params: {filter: {port: {id: 'p'}}}} as unknown as DriverProfile)).toEqual(['p'])
    })
})

describe('testValue', () => {
    it('takes the first value of the filter that suits the port', () => {
        expect(testValue(bool(false), handler({value: false}))).toBe(false)
        expect(testValue(num(1), handler({value: [null, true, 7, 8]}))).toBe(7)
        expect(testValue(bool(true), handler({value_transition: {to: true}}))).toBe(true)
        expect(testValue(bool(true), handler({value_transition: {from: false}}))).toBe(true)
        expect(testValue(bool(true), handler({value: 5}))).toBe(false)
    })

    it('takes another value than the current one without a filter', () => {
        expect(testValue(bool(true), handler())).toBe(false)
        expect(testValue(bool(null), handler())).toBe(true)
        expect(testValue(num(5), handler())).toBe(6)
        expect(testValue(num(5, {step: 0.5}), handler())).toBe(5.5)
        expect(testValue(num(0.2, {step: 0.1}), handler())).toBe(0.3)
        expect(testValue(num(5, {max: 5}), handler())).toBe(4)
        expect(testValue(num(null, {min: 2}), handler())).toBe(2)
        const choices = [{value: 1, display_name: 'On Grid'}, {value: 2, display_name: 'Outage'}]
        expect(testValue(num(1, {choices}), handler())).toBe(2)
    })
})
