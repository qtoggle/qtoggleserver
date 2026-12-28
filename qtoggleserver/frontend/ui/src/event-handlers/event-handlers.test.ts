import {describe, expect, it} from 'vitest'

import type {Driver} from '@/api/endpoints'
import type {DriverProfile, EventHandler} from '@/api/types'
import type {Attrdef, Attrdefs} from '@/attrdefs/types'
import {rowSearchText} from '@/drivers/rows'

import {
    emptyFormValues, eventsText, formValuesFrom, handlerForm, handlerRows, withFilterChoices
} from './event-handlers'

function handler(id: string, extra: Partial<EventHandler> = {}): EventHandler {
    return {id, driver: 'pkg.Notifier', driver_display_name: 'Notifier', display_name: '', enabled: true, params: {},
        profile_id: null, testable: false, error: null, ...extra}
}

function driver(properties: Attrdefs): Driver {
    return {driver: 'pkg.Notifier', display_name: 'Notifier', description: null, params: {type: 'object', properties}}
}

describe('eventsText', () => {
    it('names the events of the filter, or tells that there are no limits', () => {
        const text = (params: Record<string, unknown>) => eventsText(handler('h', {params}))
        expect(text({filter: {type: 'value-change'}})).toBe('Port value change')
        expect(text({filter: {type: ['port-add', 'odd']}})).toBe('Port add, odd')
        expect(text({filter: {port: {}}})).toBe('All events')
        expect(text({filter: null})).toBe('All events')
        expect(text({})).toBe('All events')
    })

    it('goes by the filter of the profile, unless the handler has its own', () => {
        const profile: DriverProfile = {
            id: 'p', driver: 'pkg.Notifier', driver_display_name: 'Notifier', display_name: '', error: null,
            params: {filter: {type: 'port-add'}}
        }
        const all = [handler('a', {profile_id: 'p'}), handler('b', {profile_id: 'p', params: {filter: null}})]
        expect(handlerRows(all, {p: profile}, 'events').map(row => row.events)).toEqual(['All events', 'Port add'])
    })
})

describe('handlerRows', () => {
    it('sorts by a column, with ties by label', () => {
        const all = [
            handler('b', {display_name: 'B', params: {filter: {type: 'port-add'}}}),
            handler('c', {display_name: 'Ab', enabled: false}),
            handler('a', {display_name: 'Aa', driver_display_name: 'Logger', params: {filter: {type: 'value-change'}}})
        ]
        const ids = (...args: [Parameters<typeof handlerRows>[2]?, boolean?]): string[] =>
            handlerRows(all, {}, ...args).map(r => r.id)
        expect(ids()).toEqual(['a', 'c', 'b'])
        expect(ids('events')).toEqual(['c', 'b', 'a'])
        expect(ids('driver')).toEqual(['a', 'c', 'b'])
        expect(ids('status', true)).toEqual(['c', 'a', 'b'])
    })

    it('tells nothing about the events of an unavailable handler, whose filter is hidden', () => {
        const [row] = handlerRows([handler('h', {error: 'No module', params: {filter: null}})], {})
        expect(row).toMatchObject({status: 'unavailable', events: ''})
    })

    it('never shows the random id, and goes by the driver without a display name', () => {
        const [row] = handlerRows([handler('handler_1a2b3c4d')], {})
        expect(row!.label).toBe('Notifier')
        expect(rowSearchText(row!)).toBe('Notifier Notifier pkg.Notifier')
    })
})

describe('the form', () => {
    const drivers = [driver({size: {type: 'number'}})]
    const saved = formValuesFrom(handler('h', {display_name: 'H', params: {size: 1}}), drivers)

    it('sends what the user filled in', () => {
        const values = {...emptyFormValues(), driver: 'pkg.Notifier', params: {}}
        expect(handlerForm.addBody(values, drivers))
            .toEqual({driver: 'pkg.Notifier', display_name: '', enabled: true, profile_id: null, params: {}})
        expect(handlerForm.patchBody({...saved, enabled: false}, saved, drivers))
            .toEqual({driver: 'pkg.Notifier', display_name: 'H', enabled: false, profile_id: null})
    })

    it('goes from the form to JSON and back', () => {
        const json = handlerForm.inView(saved, true, drivers)
        expect(JSON.parse(json.json!)).toEqual(
            {display_name: 'H', driver: 'pkg.Notifier', profile_id: null, params: {size: 1}, enabled: true}
        )
        const changed = handlerForm.withJSON(json, json.json!.replace('true', 'false'), drivers)
        expect(changed.enabled).toBe(false)
        expect(handlerForm.formValuesEqual(changed, saved, drivers)).toBe(false)
        const wrong = handlerForm.withJSON(json, json.json!.replace('true', '1'), drivers)
        expect(handlerForm.driverErrors(wrong, drivers, [], saved))
            .toMatchObject({valid: false, problems: [{path: 'enabled'}]})
    })

    it('refuses an id in the JSON', () => {
        const values = handlerForm.withJSON(
            handlerForm.inView(emptyFormValues(), true, drivers), '{"id": "h", "driver": "pkg.Notifier"}', drivers
        )
        expect(handlerForm.driverErrors(values, drivers, [])).toMatchObject({valid: false, problems: [{path: 'id'}]})
    })
})

describe('withFilterChoices', () => {
    const text: Attrdef = {type: 'union', variants: [{type: 'string'}, {type: 'list', items: {type: 'string'}}]}
    const ports = [{value: 'p1', display_name: 'One (p1)'}]

    it('offers ports, devices and peripherals in the filter, and lets the user type others', () => {
        const filter: Attrdef = {type: 'object', properties: {
            type: text,
            port: {type: 'object', properties: {id: text}},
            slave: {type: 'object', properties: {name: text}},
            peripheral: {type: 'object', properties: {id: text}}
        }}
        const [changed] = withFilterChoices(
            [driver({filter, other: text})], ports, [{value: 's1'}], [{value: 'inverter'}]
        )
        const {filter: result, other} = changed!.params!.properties!
        const one = {type: 'string', choices: ports, allowCustom: true}
        expect(result!.properties!.port!.properties!.id!.variants).toEqual([one, {type: 'list', items: one}])
        expect(result!.properties!.slave!.properties!.name!.variants![0]!.choices).toEqual([{value: 's1'}])
        expect(result!.properties!.peripheral!.properties!.id!.variants![0]!.choices).toEqual([{value: 'inverter'}])
        expect(result!.properties!.type).toEqual(text)
        expect(other).toEqual(text)
    })

    it('leaves drivers without a filter as they are', () => {
        const broken = {...driver({}), params: null}
        const plain = driver({filter: {type: 'string'}})
        expect(withFilterChoices([broken, plain], ports, [], [])).toEqual([broken, plain])
    })
})
