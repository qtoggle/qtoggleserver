import {describe, expect, it} from 'vitest'

import type {Driver} from '@/api/endpoints'
import type {DriverProfile, Peripheral} from '@/api/types'
import {overriddenValue} from '@/attrdefs/nested'
import {withProfiles} from '@/driver-profiles/driver-profiles'
import {copyOfPeripheral, emptyFormValues, formValuesFrom, peripheralForm} from '@/peripherals/peripherals'

import {paramsDef, withDriver, withProfile, withServerChanges} from './form'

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

    it('keeps an own object that the profile lacks', () => {
        const values = withProfile(saved({retry: true, login: {user: 'u'}}), 'work', drivers)
        expect(peripheralForm.addBody(values, drivers).params).toEqual({retry: true, login: {user: 'u'}})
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

describe('leaving the saved profile', () => {
    const own = {password: 'set', host: 'x'}
    const all = {host: 'x', password: 'set', retry: true, login: {user: 'u', key: 'set'}}

    it('takes its params as own ones, but for those that were already overridden', () => {
        for (const values of [saved(own, 'home'), copyOfPeripheral(peripheral(own, 'home'), drivers)]) {
            const left = withProfile(values, null, drivers)
            expect(peripheralForm.addBody(left, drivers)).toMatchObject({profile_id: null, params: all})
            expect(valid(left)).toBe(true)
        }
    })

    it('also takes those that were overridden until now', () => {
        const values = {...saved({host: 'x'}, 'home'), params: {}}
        expect(peripheralForm.addBody(withProfile(values, null, drivers), drivers).params).toMatchObject({host: 'h'})
    })

    it('changes nothing if it is picked again', () => {
        const values = saved(own, 'home')
        const back = withProfile(withProfile(values, null, drivers), 'home', drivers)
        expect(peripheralForm.formValuesEqual(back, values, drivers)).toBe(true)
    })

    it('gives the same params for another profile, whether through none or not', () => {
        const values = saved({}, 'home')
        const left = withProfile(values, null, drivers)
        const direct = withProfile(values, 'work', drivers)
        expect(direct.params).toEqual({retry: false})
        expect(withProfile(left, 'work', drivers).params).toEqual(direct.params)
        expect(withProfile(direct, null, drivers).params).toEqual(left.params)

        const changed = {...left, params: {...left.params as object, host: 'mine'}}
        expect(withProfile(changed, 'work', drivers).params).toEqual({host: 'mine', retry: false})
    })

    it('has no starting values of another profile left as overrides', () => {
        const values = withProfile(withProfile(saved({}, 'home'), 'work', drivers), 'cabin', drivers)
        expect(values.params).toEqual({})
    })

    it('takes them when another driver is picked and then the first one', () => {
        const other = withDriver(saved({}, 'home'), '', true, drivers)
        expect(peripheralForm.addBody(withDriver(other, 'a.Tcp', false, drivers), drivers).params)
            .toEqual({...all, host: 'h'})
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

describe('withServerChanges', () => {
    const base = saved({host: 'h', retry: true})
    const next = {...saved({host: 'h2', retry: true}), displayName: 'New', name: 'p2'}

    it('brings in what the user has not edited, which is then not sent back', () => {
        const values = {...base, params: {...base.params as object, retry: false}}
        const merged = withServerChanges(values, base, next)
        expect(merged).toMatchObject({conflict: false, values: {name: 'p2', displayName: 'New', json: null}})
        expect(peripheralForm.patchBody(merged.values, next, drivers))
            .toMatchObject({name: 'p2', params: {host: 'h2', retry: false}})
    })

    it('keeps what the user has edited, and tells when the server has changed it, too', () => {
        const values = {...base, displayName: 'Mine', params: {host: 'mine', retry: true}}
        const merged = withServerChanges(values, base, next)
        expect(merged).toMatchObject({
            conflict: true, values: {name: 'p2', displayName: 'Mine', params: {host: 'mine', retry: true}}
        })
    })

    it('does not mix the params of two drivers', () => {
        const values = withDriver(base, 'a.Other', false, drivers)
        const merged = withServerChanges(values, base, next)
        expect(merged).toMatchObject({conflict: true, values: {name: 'p2', driver: 'a.Other', params: values.params}})
        expect(withServerChanges({...base, forceEnabled: 'enabled'}, base, withDriver(next, 'a.Other', false, drivers)))
            .toMatchObject({conflict: false, values: {forceEnabled: 'enabled', driver: 'a.Other', params: next.params}})
    })
})
