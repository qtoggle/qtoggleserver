import {describe, expect, it} from 'vitest'

import type {Peripheral, SlaveDevice} from '@/api/types'

import {
    addBody, formErrors, formValuesEqual, formValuesFrom, fromChoice, parseParams, peripheralRows, peripheralsByPort,
    peripheralStatus, rowSearchText, shortDriver, toChoice, validateName
} from './peripherals'

function peripheral(id: string, extra: Partial<Peripheral> = {}): Peripheral {
    return {id, name: id, display_name: '', driver: 'pkg.mod.Driver', params: {}, force_enabled: null, enabled: true,
        online: true, static: false, ports: [], ...extra}
}

describe('peripheralsByPort', () => {
    it('maps each port to its peripheral', () => {
        const a = peripheral('a', {ports: ['a.p1', 'a.p2']})
        const b = peripheral('b', {ports: ['p3']})
        const byPort = peripheralsByPort([a, b, peripheral('c')])
        expect([...byPort.keys()]).toEqual(['a.p1', 'a.p2', 'p3'])
        expect(byPort.get('a.p2')).toBe(a)
        expect(byPort.get('p3')).toBe(b)
    })
})

describe('peripheralStatus', () => {
    it('tells the states apart', () => {
        expect(peripheralStatus(peripheral('a'))).toBe('online')
        expect(peripheralStatus(peripheral('a', {online: false}))).toBe('offline')
        expect(peripheralStatus(peripheral('a', {enabled: false, online: false}))).toBe('disabled')
    })

    it('counts a missing online state as online', () => {
        expect(peripheralStatus({...peripheral('a'), online: undefined} as unknown as Peripheral)).toBe('online')
    })
})

describe('peripheralRows', () => {
    it('sorts naturally by label and uses the id without a display name', () => {
        const rows = peripheralRows([
            peripheral('p10'), peripheral('p2'), peripheral('zz', {display_name: 'Alpha'})
        ])
        expect(rows.map(r => r.label)).toEqual(['Alpha', 'p2', 'p10'])
    })

    it('searches the label, id and full driver', () => {
        const row = peripheralRows([peripheral('p1', {display_name: 'Heater', driver: 'a.b.Boiler'})])[0]!
        expect(row.shortDriver).toBe('Boiler')
        expect(rowSearchText(row)).toBe('Heater p1 a.b.Boiler')
    })
})

describe('shortDriver', () => {
    it('keeps the class name', () => {
        expect(shortDriver('a.b.C')).toBe('C')
        expect(shortDriver('C')).toBe('C')
    })
})

describe('force enabled choices', () => {
    it('map both ways', () => {
        expect([true, false, null].map(toChoice)).toEqual(['enabled', 'disabled', 'auto'])
        expect(['enabled', 'disabled', 'auto'].map(c => fromChoice(c as 'auto'))).toEqual([true, false, null])
        expect(toChoice(undefined)).toBe('auto')
    })
})

describe('parseParams', () => {
    it('reads an object, and nothing as no parameters', () => {
        expect(parseParams('{"a": 1}')).toEqual({value: {a: 1}})
        expect(parseParams('  ')).toEqual({value: {}})
    })

    it('refuses bad JSON and non-objects', () => {
        expect(parseParams('{')).toEqual({error: 'Enter a valid JSON'})
        expect(parseParams('[1]')).toHaveProperty('error', 'Enter a JSON object, such as {"key": "value"}.')
        expect(parseParams('3')).toHaveProperty('error')
        expect(parseParams('null')).toHaveProperty('error')
    })
})

describe('validateName', () => {
    const slaves = {hub: {name: 'hub'}} as unknown as Record<string, SlaveDevice>

    it('accepts no name and valid names', () => {
        expect(validateName('', slaves)).toBeNull()
        expect(validateName('my_p.1-x', slaves)).toBeNull()
    })

    it('refuses bad characters and a leading digit', () => {
        expect(validateName('my p', slaves)).toBe('Only letters, digits, hyphens, underscores and dots are permitted.')
        expect(validateName('1abc', slaves)).not.toBeNull()
        expect(validateName('a'.repeat(65), slaves)).not.toBeNull()
    })

    it('refuses the name of a slave device', () => {
        expect(validateName('hub', slaves)).toBe('This name is reserved for the ports of device "hub".')
        expect(validateName('hub.extra', slaves)).toBe('This name is reserved for the ports of device "hub".')
        expect(validateName('hubx.extra', slaves)).toBeNull()
    })
})

describe('forms', () => {
    it('fills the form from a peripheral, with indented parameters', () => {
        const values = formValuesFrom(peripheral('p', {name: null, params: {a: 1}, force_enabled: false}))
        expect(values).toEqual({name: '', displayName: '', driver: 'pkg.mod.Driver', params: '{\n    "a": 1\n}',
            forceEnabled: 'disabled'})
    })

    it('does not count reformatted parameters as a change', () => {
        const base = formValuesFrom(peripheral('p', {params: {a: 1}}))
        expect(formValuesEqual(base, {...base, params: '{"a":1}'})).toBe(true)
        expect(formValuesEqual(base, {...base, params: '{"a":2}'})).toBe(false)
        expect(formValuesEqual(base, {...base, forceEnabled: 'enabled'})).toBe(false)
        expect(formValuesEqual(base, {...base, params: '{'})).toBe(false)
    })

    it('needs a driver and valid fields', () => {
        const base = formValuesFrom(peripheral('p'))
        expect(formErrors(base, {}).valid).toBe(true)
        expect(formErrors({...base, driver: ' '}, {}).valid).toBe(false)
        expect(formErrors({...base, params: '{'}, {})).toMatchObject({params: 'Enter a valid JSON', valid: false})
        expect(formErrors({...base, name: 'a b'}, {})).toMatchObject({valid: false})
    })

    it('builds the body, with no name as null', () => {
        const values = {name: '', displayName: 'Lamp', driver: ' a.B ', params: '{"x": 2}', forceEnabled: 'enabled'}
        expect(addBody(values as never)).toEqual({
            driver: 'a.B', name: null, display_name: 'Lamp', force_enabled: true, params: {x: 2}
        })
    })
})
