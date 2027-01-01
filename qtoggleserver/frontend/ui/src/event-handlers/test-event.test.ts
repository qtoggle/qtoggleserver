import {describe, expect, it} from 'vitest'

import type {DeviceAttrs, DriverProfile, EventHandler, Peripheral, Port, SlaveDevice} from '@/api/types'

import {eventSubject, hasTestAttrs, testIds, testParams, testType} from './test-event'

const handler = (filter?: unknown) => ({params: filter ? {filter} : {}}) as unknown as EventHandler
const profile = (filter: unknown) => ({params: {filter}}) as unknown as DriverProfile
const bool = (value: boolean | null) => ({id: 'b', type: 'boolean', value}) as Port
const num = (value: number | null, extra: Partial<Port> = {}) => ({id: 'n', type: 'number', value, ...extra}) as Port
const OFFLINE = {attrs: {enabled: true}, attr_transitions: {online: {from: true, to: false}}}

describe('testType', () => {
    it('takes the first type that the filter accepts', () => {
        expect(testType(handler())).toBe('value-change')
        expect(testType(handler({type: ['port-add', 'port-remove']}))).toBe('port-add')
        expect(testType(handler(), profile({type: 'device-update'}))).toBe('device-update')
        expect(testType(handler({port: {value: true}}))).toBe('value-change')
        expect(testType(handler({port: OFFLINE}))).toBe('port-update')
        expect(testType(handler({slave: {}}))).toBe('slave-device-update')
        expect(testType(handler({peripheral: {}}))).toBe('peripheral-update')
        expect(testType(handler({device: {}}))).toBe('device-update')
    })
})

describe('eventSubject', () => {
    it('tells what there is to pick', () => {
        expect(['value-change', 'port-add', 'slave-device-remove', 'peripheral-update', 'device-update', 'full-update']
            .map(eventSubject)).toEqual(['port', 'port', 'slave', 'peripheral', null, null])
    })
})

describe('testIds', () => {
    it('gives what the filter asks for, also the one in the profile', () => {
        expect(testIds('port', handler({port: {id: 'a'}}))).toEqual(['a'])
        expect(testIds('peripheral', handler({peripheral: {id: ['a', 'b']}}))).toEqual(['a', 'b'])
        expect(testIds('slave', handler({slave: {name: 'hub'}}))).toEqual(['hub'])
        expect(testIds('port', handler())).toEqual([])
        expect(testIds('port', handler(), profile({port: {id: 'p'}}))).toEqual(['p'])
    })
})

describe('hasTestAttrs', () => {
    it('looks for the attributes that must exist', () => {
        const zigbee = handler({port: {has_attrs: ['ieee_address']}})
        expect(hasTestAttrs('port', bool(true), zigbee)).toBe(false)
        expect(hasTestAttrs('port', {...bool(true), ieee_address: '0x1'}, zigbee)).toBe(true)
        expect(hasTestAttrs('port', bool(true), handler())).toBe(true)
        const slave = {name: 'hub', attrs: {battery: 5}} as unknown as SlaveDevice
        expect(hasTestAttrs('slave', slave, handler({slave: {has_attrs: ['battery', 'name']}}))).toBe(true)
    })
})

describe('testParams', () => {
    const change = (port: Port, filter?: unknown) => {
        const {value, old_value} = testParams('value-change', port, handler(filter && {port: filter}))

        return [old_value, value]
    }

    it('takes the first value of the filter that suits the port', () => {
        expect(change(bool(false), {value: false})).toEqual([true, false])
        expect(change(num(1), {value: [null, true, 7, 8]})).toEqual([1, 7])
        expect(change(bool(true), {value_transition: {to: true}})).toEqual([false, true])
        expect(change(bool(true), {value_transition: {from: false}})).toEqual([false, true])
        expect(change(num(1), {value_transition: {from: 3, to: 4}})).toEqual([3, 4])
        expect(change(num(4), {value: 4})).toEqual([5, 4])
        expect(change(bool(true), {value: 5})).toEqual([true, false])
    })

    it('takes another value than the current one without a filter', () => {
        expect(change(bool(true))).toEqual([true, false])
        expect(change(bool(null))).toEqual([null, true])
        expect(change(num(5))).toEqual([5, 6])
        expect(change(num(0.2, {step: 0.1}))).toEqual([0.2, 0.3])
        expect(change(num(5, {max: 5}))).toEqual([5, 4])
        expect(change(num(null, {min: 2}))).toEqual([null, 2])
        const choices = [{value: 1, display_name: 'On Grid'}, {value: 2, display_name: 'Outage'}]
        expect(change(num(1, {choices}))).toEqual([1, 2])
    })

    it('changes the actual attributes to what the filter waits for', () => {
        const port = {...bool(true), enabled: false, online: true, definitions: {}}
        expect(testParams('port-update', port, handler({port: {...OFFLINE, value: [false]}})))
            .toEqual({id: 'b', type: 'boolean', value: false, enabled: true, online: false})
        const peripheral = {id: 'p', enabled: true, online: true} as Peripheral
        expect(testParams('peripheral-update', peripheral, handler({peripheral: {
            attrs: {enabled: [false, true]}, attr_transitions: {online: {from: true}}
        }}))).toEqual({id: 'p', enabled: true, online: false})
        const device = {name: 'x', definitions: {}} as unknown as DeviceAttrs
        expect(testParams('device-update', device, handler())).toEqual({name: 'x'})
    })

    it('puts the attributes of a slave device where they belong', () => {
        const slave = {name: 'hub', online: true, attrs: {display_name: 'Hub'}} as unknown as SlaveDevice
        expect(testParams('slave-device-update', slave, handler({slave: {
            attrs: {display_name: 'Other', battery: 5}, attr_transitions: {online: {to: false}}
        }}))).toEqual({name: 'hub', online: false, attrs: {display_name: 'Other', battery: 5}})
    })

    it('makes up a new id for a renamed port', () => {
        expect(testParams('port-rename', bool(true), handler())).toEqual({id: 'b', new_id: 'b_new'})
    })

    it('gives only what tells about something removed', () => {
        expect(testParams('port-remove', bool(true), handler())).toEqual({id: 'b', permanent: true})
        expect(testParams('slave-device-remove', {name: 'hub'} as SlaveDevice, handler())).toEqual({name: 'hub'})
        expect(testParams('peripheral-remove', {id: 'p'} as Peripheral, handler())).toEqual({id: 'p'})
        expect(testParams('full-update', null, handler())).toEqual({})
        expect(testParams('port-update', null, handler())).toEqual({})
    })
})
