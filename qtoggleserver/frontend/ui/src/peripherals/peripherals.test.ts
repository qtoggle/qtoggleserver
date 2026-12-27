import {describe, expect, it} from 'vitest'

import type {Driver} from '@/api/endpoints'
import type {Peripheral, SlaveDevice} from '@/api/types'
import type {Attrdef, Attrdefs} from '@/attrdefs/types'
import {parseParams, unknownParams, withDriver} from '@/drivers/form'
import {rowSearchText} from '@/drivers/rows'

import {
    emptyFormValues, formErrors, formValuesFrom, fromChoice, peripheralForm, peripheralRows, peripheralsByPort,
    peripheralStatus, toChoice, validateName
} from './peripherals'
import type {PeripheralFormValues} from './peripherals'

const {addBody, formValuesEqual, hasBrokenJSON, inView, patchBody, withJSON} = peripheralForm

function peripheral(id: string, extra: Partial<Peripheral> = {}): Peripheral {
    return {id, name: id, display_name: '', driver: 'pkg.mod.Driver', error: null, driver_display_name: 'Driver',
        profile_id: null, params: {}, force_enabled: null, enabled: true, online: true, ports: [], ...extra}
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

    it('tells when the server could not create one, even if it should run', () => {
        expect(peripheralStatus(peripheral('a', {error: 'No module', enabled: true}))).toBe('unavailable')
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

    it('sorts by a column, with ties by label', () => {
        const all = [
            peripheral('a', {driver_display_name: 'Meter', ports: ['a.1', 'a.2']}),
            peripheral('b', {driver_display_name: 'Boiler', enabled: false}),
            peripheral('c', {driver_display_name: 'Meter', online: false})
        ]
        const ids = (...args: [Parameters<typeof peripheralRows>[1], boolean?]): string[] =>
            peripheralRows(all, ...args).map(r => r.id)
        expect(ids('label', true)).toEqual(['c', 'b', 'a'])
        expect(ids('driver')).toEqual(['b', 'a', 'c'])
        expect(ids('driver', true)).toEqual(['a', 'c', 'b'])
        expect(ids('ports')).toEqual(['b', 'c', 'a'])
        expect(ids('status')).toEqual(['a', 'c', 'b'])
    })

    it('searches the label, id, and the name and path of the driver', () => {
        const boiler = {driver: 'a.b.Boiler', driver_display_name: 'Big Boiler'}
        const row = peripheralRows([peripheral('p1', {display_name: 'Heater', ...boiler})])[0]!
        expect(row.driverName).toBe('Big Boiler')
        expect(rowSearchText(row)).toBe('Heater p1 Big Boiler a.b.Boiler')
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
        expect(parseParams('{')).toEqual({error: 'Enter valid JSON.'})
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

const PORTS: Attrdef = {type: 'object', required: true, values: {type: 'object', properties: {reg: {type: 'number'}}}}
const PASSWORD: Attrdef = {type: 'string', sensitive: true}

function driver(path: string, properties: Attrdefs | null): Driver {
    return {driver: path, display_name: path, description: null, params: properties && {type: 'object', properties}}
}

const DRIVERS = [
    driver('a.Tcp', {host: {type: 'string', required: true, min: 1}, port: {type: 'number', default: 502},
        password: PASSWORD, ports: PORTS}),
    driver('a.Http', {host: {type: 'string', max: 5}, port: {type: 'string'}, password: {...PASSWORD, min: 2}}),
    {...driver('a.Broken', null), error: 'no such module'}
]

function saved(params: Record<string, unknown>, path = 'a.Tcp') {
    return formValuesFrom(peripheral('p', {driver: path, params}), DRIVERS)
}

describe('form values', () => {
    it('hold what the fields of the params edit', () => {
        const values = saved({host: 'h', password: 'set', ports: {x: {reg: 1}}})
        expect(values).toMatchObject({name: 'p', driver: 'a.Tcp', custom: false, forceEnabled: 'auto'})
        expect(values.params).toEqual({host: 'h', password: '*****', ports: [{key: 'x', value: {reg: 1}}]})
    })

    it('hold JSON for a driver without definitions', () => {
        expect(saved({a: 1}, 'b.Other')).toMatchObject({custom: true, params: '{\n    "a": 1\n}'})
        expect(saved({a: 1}, 'a.Broken')).toMatchObject({custom: false, params: '{\n    "a": 1\n}'})
    })

    it('compare by what is sent', () => {
        const json = saved({a: 1}, 'b.Other')
        expect(formValuesEqual(json, {...json, params: '{"a":1}'}, DRIVERS)).toBe(true)
        expect(formValuesEqual(json, {...json, params: '{"a":2}'}, DRIVERS)).toBe(false)
        expect(formValuesEqual(json, {...json, params: '{'}, DRIVERS)).toBe(false)
        const fields = saved({host: 'h'})
        expect(formValuesEqual(fields, saved({host: 'h'}), DRIVERS)).toBe(true)
        expect(formValuesEqual(fields, saved({host: 'g'}), DRIVERS)).toBe(false)
        expect(formValuesEqual(fields, {...fields, forceEnabled: 'enabled'}, DRIVERS)).toBe(false)
    })

    it('leave out saved params that the driver does not take', () => {
        const old = peripheral('p', {driver: 'a.Tcp', params: {host: 'h', gone: 1}})
        expect(unknownParams(old, DRIVERS)).toEqual(['gone'])
        expect(formValuesFrom(old, DRIVERS).params).toEqual({host: 'h'})
        expect(unknownParams({...old, driver: 'b.Other'}, DRIVERS)).toEqual([])
    })
})

describe('withDriver', () => {
    it('keeps the values that the new driver takes too', () => {
        const values = {...emptyFormValues(), ...saved({host: 'h', port: 1})}
        expect(withDriver(values, 'a.Http', false, DRIVERS).params).toEqual({host: 'h'})
        const long = saved({host: 'long host'})
        expect(withDriver(long, 'a.Http', false, DRIVERS).params).toEqual({})
    })

    it('brings the values back with the old driver', () => {
        const values = saved({host: 'long host', port: 1, password: 'set', ports: {x: {}}})
        const back = withDriver(withDriver(values, 'a.Http', false, DRIVERS), 'a.Tcp', false, DRIVERS)
        expect(formValuesEqual(back, values, DRIVERS)).toBe(true)
        const custom = withDriver(withDriver(values, 'a.Tcp', true, DRIVERS), 'a.Tcp', false, DRIVERS)
        expect(custom.params).toEqual(values.params)
    })

    it('does not bring back a value that was removed in the meantime', () => {
        const first = withDriver(saved({host: 'h'}), 'a.Http', false, DRIVERS)
        const cleared = withDriver({...first, params: {}}, 'a.Tcp', false, DRIVERS)
        expect(cleared.params).toEqual({ports: []})
    })

    it('does not give a secret to another driver', () => {
        const values = {...saved({host: 'h'}), params: {host: 'h', password: 'typed'}}
        expect(withDriver(values, 'a.Http', false, DRIVERS).params).toEqual({host: 'h'})
    })

    it('takes any names in JSON', () => {
        const json = withDriver({...emptyFormValues(), params: '{"toString": 1}'}, 'x', true, DRIVERS)
        expect(withDriver(json, 'a.Http', false, DRIVERS).params).toEqual({})
    })

    it('goes to JSON and back', () => {
        const json = withDriver(saved({host: 'h', password: 'set'}), 'b.Other', true, DRIVERS)
        expect(JSON.parse(String(json.params))).toEqual({host: 'h', password: 'set'})
        const edited = {...json, params: '{"host": "g", "port": 5}'}
        expect(withDriver(edited, 'a.Tcp', false, DRIVERS).params).toEqual({host: 'g', port: 5, ports: []})
        expect(withDriver(emptyFormValues(), 'x', true, DRIVERS).params).toBe('')
    })
})

describe('formErrors', () => {
    it('needs a driver, a valid name and valid params', () => {
        const values = saved({host: 'h', ports: {}})
        expect(formErrors(values, {}, DRIVERS).valid).toBe(true)
        expect(formErrors({...values, driver: ' '}, {}, DRIVERS)).toMatchObject({valid: false})
        expect(formErrors({...values, name: 'a b'}, {}, DRIVERS)).toMatchObject({valid: false})
        expect(formErrors({...values, params: {}}, {}, DRIVERS)).toMatchObject({
            params: {inside: {host: {message: 'This field is required.'}}}, valid: false
        })
        expect(formErrors({...saved({}, 'b.Other'), params: '{'}, {}, DRIVERS)).toMatchObject({
            params: {message: 'Enter valid JSON.'}, valid: false
        })
    })

    it('lets saved params stay wrong', () => {
        const values = saved({})
        expect(formErrors({...values, displayName: 'x'}, {}, DRIVERS, values).valid).toBe(true)
        expect(formErrors({...values, params: {port: 1}}, {}, DRIVERS, values).valid).toBe(false)
    })
})

describe('request bodies', () => {
    it('have no name as null, and JSON as an object', () => {
        const values: PeripheralFormValues = {
            ...emptyFormValues(), displayName: 'Lamp', driver: ' a.B ', custom: true, params: '{"x": 2}',
            forceEnabled: 'enabled'
        }
        expect(addBody(values, DRIVERS)).toEqual({
            driver: 'a.B', name: null, display_name: 'Lamp', force_enabled: true, profile_id: null, params: {x: 2}
        })
    })

    it('say that an untouched password stays the same', () => {
        const values = saved({host: 'h', password: 'set', ports: {}})
        const params = {...values.params as object, host: 'g'}
        expect(patchBody({...values, params}, values, DRIVERS).params)
            .toEqual({host: 'g', password: 'set', ports: {}})
        expect(patchBody({...values, params: {host: 'h', password: 'new'}}, values, DRIVERS).params)
            .toEqual({host: 'h', password: 'new'})
    })

    it('leave out params that stay the same', () => {
        const values = saved({host: 'h'})
        expect(patchBody({...values, displayName: 'x'}, values, DRIVERS)).toEqual({
            driver: 'a.Tcp', name: 'p', display_name: 'x', force_enabled: null, profile_id: null
        })
    })
})

describe('the JSON view', () => {
    const base = saved({host: 'h', password: 'set', ports: {x: {reg: 1}}})
    const view = inView(base, true, DRIVERS)
    const edit = (change: Record<string, unknown>) => (
        withJSON(view, JSON.stringify({...JSON.parse(view.json!) as object, ...change}), DRIVERS)
    )
    const problems = (values: PeripheralFormValues) => formErrors(values, {}, DRIVERS).problems

    it('shows all values, and is no change by itself', () => {
        expect(JSON.parse(view.json!)).toEqual({
            name: 'p', display_name: '', driver: 'a.Tcp', force_enabled: null, profile_id: null,
            params: {host: 'h', password: 'set', ports: {x: {reg: 1}}}
        })
        expect(formValuesEqual(view, base, DRIVERS)).toBe(true)
        expect(formErrors(view, {}, DRIVERS)).toMatchObject({problems: [], valid: true})
        expect(inView(view, false, DRIVERS)).toEqual(base)
    })

    it('changes the fields as the text changes', () => {
        const values = edit({name: 'q', force_enabled: false, params: {host: 'g', password: 'new', ports: {}}})
        expect(values).toMatchObject({name: 'q', forceEnabled: 'disabled'})
        expect(values.params).toEqual({host: 'g', password: 'new', ports: []})
        expect(patchBody(values, base, DRIVERS).params).toEqual({host: 'g', password: 'new', ports: {}})
        expect(edit({params: {host: 'g', password: 'set', ports: {}}}).params).toMatchObject({password: '*****'})
    })

    it('changes the driver too', () => {
        expect(edit({driver: 'a.Http', params: {port: 'x'}})).toMatchObject({custom: false, params: {port: 'x'}})
        expect(edit({driver: 'b.Other', params: {a: 1}})).toMatchObject({custom: true, params: '{\n    "a": 1\n}'})
    })

    it('asks for the secrets of a copy, since they only show as set', () => {
        const copy = withJSON(emptyFormValues(), view.json!, DRIVERS)
        expect(problems(copy)).toMatchObject([{path: 'params.password'}])
        expect(formErrors(copy, {}, DRIVERS).valid).toBe(false)

        const typed = withJSON(copy, view.json!.replace('"set"', '"mine"'), DRIVERS)
        expect(formErrors(typed, {}, DRIVERS)).toMatchObject({problems: [], valid: true})
        expect(addBody(typed, DRIVERS).params).toMatchObject({password: 'mine'})
    })

    it('keeps the last good fields while the text has errors', () => {
        const broken = withJSON(view, view.json!.slice(0, -1), DRIVERS)
        expect(broken).toMatchObject({params: base.params, name: 'p'})
        expect(hasBrokenJSON(broken, DRIVERS)).toBe(true)
        expect(formValuesEqual(broken, base, DRIVERS)).toBe(false)
        expect(formErrors(broken, {}, DRIVERS)).toMatchObject({
            problems: [{message: 'This is not valid JSON.'}], valid: false
        })
        expect(inView(broken, false, DRIVERS)).toEqual(base)
    })

    it('says where the errors are', () => {
        expect(problems(edit({params: {hots: 'h'}}))).toEqual([
            {path: 'params.hots', message: 'There is no such field.'}
        ])
        expect(problems(edit({params: {host: 'h', port: 'x', ports: {}}}))).toEqual([
            {path: 'params.port', message: 'This must be a number.'}
        ])
        expect(problems(edit({params: {host: 'h', ports: {x: {reg: 'y'}}}}))).toEqual([
            {path: 'params.ports.x.reg', message: 'This must be a number.'}
        ])
        expect(problems(edit({more: 1}))).toEqual([{path: 'more', message: 'There is no such field.'}])
        expect(problems(edit({name: 'a b', params: {host: '', ports: {}}})).map(({path}) => path))
            .toEqual(['name', 'params.host'])
        expect(problems(withJSON(view, '[1]', DRIVERS))).toEqual([{path: '', message: 'This must be an object.'}])
    })
})
