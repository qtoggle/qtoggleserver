import {describe, expect, it} from 'vitest'

import type {Driver} from '@/api/endpoints'
import type {DriverProfile, Peripheral} from '@/api/types'
import {overriddenValue} from '@/attrdefs/nested'
import {withProfiles} from '@/driver-profiles/driver-profiles'
import {copyOfPeripheral, emptyFormValues, formValuesFrom, peripheralForm} from '@/peripherals/peripherals'

import {paramsDef, withDriver, withProfile} from './form'

const DRIVER: Driver = {
    driver: 'a.Tcp', display_name: 'Tcp', description: null, params: {type: 'object', properties: {
        host: {type: 'string', required: true},
        password: {type: 'string', sensitive: true},
        retry: {type: 'boolean', required: true},
        login: {type: 'object', properties: {user: {type: 'string'}, key: {type: 'string', sensitive: true}}}
    }}
}

function profile(id: string, params: Record<string, unknown>): DriverProfile {
    return {id, driver: 'a.Tcp', driver_display_name: 'Tcp', display_name: id, params, error: null}
}

const drivers = withProfiles([DRIVER, {...DRIVER, driver: 'a.Other'}], [
    profile('home', {host: 'h', password: 'set', retry: true, login: {user: 'u', key: 'set'}}),
    profile('work', {host: 'w'}),
    profile('cabin', {retry: true})
])

function peripheral(params: Record<string, unknown>, profile_id: string | null = null): Peripheral {
    return {id: 'p', name: 'p', display_name: '', driver: 'a.Tcp', driver_display_name: 'Tcp', profile_id, params,
        force_enabled: null, enabled: true, online: true, ports: [], error: null}
}

const saved = (...args: Parameters<typeof peripheral>) => formValuesFrom(peripheral(...args), drivers)
const valid = (values: ReturnType<typeof saved>) => peripheralForm.driverErrors(values, drivers, []).valid

describe('withProfile', () => {
    it('leaves what a new form starts with to the profile', () => {
        const empty = withDriver(emptyFormValues(), 'a.Tcp', false, drivers)
        expect(empty.params).toEqual({retry: false})
        const values = withProfile(empty, 'home', drivers)
        expect(values.params).toEqual({})
        expect(valid(values)).toBe(true)
        expect(withProfile(values, null, drivers).params).toEqual({retry: false})
    })

    it('keeps what the user has overridden in a new form, even if a new form starts with the same', () => {
        const values = {...withProfile(withDriver(emptyFormValues(), 'a.Tcp', false, drivers), 'home', drivers),
            params: {retry: false}}
        expect(withProfile(values, 'cabin', drivers).params).toEqual({retry: false})
    })

    it('keeps own params that differ, also in a copy', () => {
        const item = peripheral({host: 'x', retry: false})
        for (const values of [formValuesFrom(item, drivers), copyOfPeripheral(item, drivers)]) {
            expect(withProfile(values, 'home', drivers).params).toEqual({host: 'x', retry: false})
        }
    })

    it('drops own params that are the same, and takes them back without the profile', () => {
        const values = saved({host: 'h', retry: true})
        const picked = withProfile(values, 'home', drivers)
        expect(picked.params).toEqual({})
        expect(withProfile(picked, 'work', drivers).params).toEqual({host: 'h', retry: true})
        expect(peripheralForm.formValuesEqual(withProfile(picked, null, drivers), values, drivers)).toBe(true)
    })

    it('keeps hidden secrets, which may differ', () => {
        const params = {password: 'set', login: {user: 'u', key: 'set'}}
        const values = withProfile(saved({host: 'h', retry: true, ...params}), 'home', drivers)
        expect(peripheralForm.addBody(values, drivers).params).toEqual(params)
    })
})

describe('a form with a profile', () => {
    it('needs only the params that the profile lacks', () => {
        expect(valid(saved({}, 'home'))).toBe(true)
        expect(valid(saved({}, 'work'))).toBe(false)
        expect(valid(saved({retry: true}, 'work'))).toBe(true)
    })

    it('needs a value for an overridden param', () => {
        expect(valid({...saved({}, 'home'), params: {password: undefined}})).toBe(false)
        expect(valid({...saved({}, 'home'), params: {password: 'x'}})).toBe(true)
    })

    it('has no overridden param without a value in the JSON view', () => {
        const values = {...saved({}, 'home'), params: {password: undefined}}
        const view = peripheralForm.inView(values, true, drivers)
        expect(view.params).toEqual({})
        expect(valid(view)).toBe(true)
    })

    it('starts overriding with the value of the profile, but without its secrets', () => {
        const {host, password, login} = paramsDef(saved({}, 'home'), drivers).properties!
        expect(overriddenValue(host!)).toBe('h')
        expect(overriddenValue(password!)).toBeUndefined()
        expect(overriddenValue(login!)).toEqual({user: 'u'})
    })

    it('refuses an unknown profile, unless it was already there', () => {
        const values = saved({host: 'h', retry: true}, 'gone')
        expect(peripheralForm.driverErrors(values, drivers, [])).toMatchObject(
            {valid: false, problems: [{path: 'profile_id'}]}
        )
        expect(peripheralForm.driverErrors(values, drivers, [], values).valid).toBe(true)
    })

    it('loses the profile along with the driver', () => {
        const values = withDriver(saved({host: 'x'}, 'home'), 'a.Other', false, drivers)
        expect(values).toMatchObject({profileId: null, params: {host: 'x', retry: false}})
    })
})
