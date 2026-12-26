import {describe, expect, it} from 'vitest'

import type {Driver} from '@/api/endpoints'
import type {DriverProfile, EventHandler, Peripheral} from '@/api/types'

import {
    addProfilePath, copyOfProfile, dependentInstances, emptyFormValues, formValuesFrom, instancesText, profileForm,
    profileFormErrors, profilePath, profileRows, withOptionalParams
} from './driver-profiles'

function profile(id: string, extra: Partial<DriverProfile> = {}): DriverProfile {
    return {id, driver: 'pkg.Client', driver_display_name: 'Client', display_name: '', params: {}, error: null,
        ...extra}
}

function peripheral(id: string, extra: Partial<Peripheral> = {}): Peripheral {
    return {id, name: id, display_name: '', driver: 'pkg.Client', driver_display_name: 'Client', profile_id: null,
        params: {}, force_enabled: null, enabled: true, online: true, ports: [], error: null, ...extra}
}

function handler(id: string, extra: Partial<EventHandler> = {}): EventHandler {
    return {id, driver: 'pkg.Push', driver_display_name: 'Push', display_name: '', enabled: true, profile_id: null,
        params: {}, error: null, ...extra}
}

const instances = {
    peripherals: {
        b: peripheral('b', {profile_id: 'p'}),
        a: peripheral('a', {profile_id: 'p', error: 'No module'}), c: peripheral('c')
    },
    eventHandlers: {h: handler('h', {profile_id: 'p', display_name: 'Alarm', enabled: false})}
}

const DRIVERS: Driver[] = withOptionalParams([
    {
        driver: 'pkg.Client', display_name: 'Client', description: null, params: {type: 'object', properties: {
            host: {type: 'string', required: true},
            secure: {type: 'boolean', required: true},
            login: {type: 'object', properties: {user: {type: 'string', required: true, min: 1}}, required: true}
        }}
    },
    {driver: 'pkg.Broken', display_name: 'Broken', description: null, params: null, error: 'No module'}
])

describe('driver profiles', () => {
    it('has a page for each kind and profile', () => {
        expect(profilePath('peripheral', 'a b')).toBe('/profiles/peripherals/a%20b')
        expect(addProfilePath('event-handler')).toBe('/profiles/event-handlers/add/new')
    })

    it('finds what uses a profile, among its own kind', () => {
        expect(dependentInstances('peripheral', 'p', instances)).toEqual([
            {id: 'a', label: 'a', status: 'unavailable', path: '/peripherals/a'},
            {id: 'b', label: 'b', status: 'online', path: '/peripherals/b'}
        ])
        expect(dependentInstances('event-handler', 'p', instances)).toEqual([
            {id: 'h', label: 'Alarm', status: 'disabled', path: '/event-handlers/h'}
        ])
        expect(dependentInstances('event-handler', 'q', instances)).toEqual([])
    })

    it('lists profiles with how many use them', () => {
        const profiles = [profile('q', {display_name: 'Garden', error: 'No module'}), profile('p')]
        expect(profileRows('peripheral', profiles, instances)).toEqual([
            {
                id: 'p', label: 'Client', driver: 'pkg.Client', driverName: 'Client',
                status: 'online', instanceCount: 2
            },
            {
                id: 'q', label: 'Garden', driver: 'pkg.Client', driverName: 'Client',
                status: 'unavailable', instanceCount: 0
            }
        ])
        expect(profileRows('peripheral', profiles, instances, 'instances').map(r => r.id)).toEqual(['q', 'p'])
        expect([0, 1, 2].map(n => instancesText('peripheral', n))).toEqual([
            'Not used', '1 peripheral', '2 peripherals'
        ])
    })
})

describe('profile form', () => {
    const saved = formValuesFrom(profile('p', {params: {host: 'h'}}), DRIVERS)

    it('needs none of the params, and sends only those that are set', () => {
        const values = {...emptyFormValues(), driver: 'pkg.Client', params: {}}
        expect(profileFormErrors(values, DRIVERS).valid).toBe(true)
        expect(profileForm.addBody(values, DRIVERS)).toEqual({driver: 'pkg.Client', display_name: '', params: {}})
    })

    it('starts without any param when a driver is picked', () => {
        const values = profileForm.withJSON(emptyFormValues(), '{"driver": "pkg.Client"}', DRIVERS)
        expect(values.params).toEqual({})
    })

    it('still checks the params that are there, also inside them', () => {
        const values = {...saved, params: {login: {}}}
        expect(profileFormErrors(values, DRIVERS, saved).valid).toBe(false)
    })

    it('clears a param', () => {
        expect(profileForm.patchBody({...saved, params: {}}, saved, DRIVERS)).toMatchObject({params: {}})
    })

    it('does not let the driver of a saved profile change', () => {
        const values = profileForm.withJSON(saved, '{"driver": "pkg.Other"}', DRIVERS)
        const errors = profileFormErrors(values, DRIVERS, saved)
        expect(errors.valid).toBe(false)
        expect(errors.problems).toEqual([{path: 'driver', message: 'The driver of a profile can\'t be changed.'}])
    })

    it('starts a copy with everything, and takes the secrets from the original', () => {
        const copy = copyOfProfile(profile('p', {display_name: 'Home', params: {host: 'h'}}), DRIVERS)
        expect(profileForm.addBody(copy, DRIVERS)).toEqual({
            driver: 'pkg.Client', display_name: 'Home', params: {host: 'h'}, copy_of: 'p'
        })
    })
})
