import {describe, expect, it} from 'vitest'

import type {Driver} from '@/api/endpoints'
import type {EventHandler} from '@/api/types'
import type {Attrdef, Attrdefs} from '@/attrdefs/types'

import {
    emptyFormValues, eventsText, formErrors, formValuesFrom, handlerForm, handlerRows, withFilterChoices
} from './event-handlers'

function handler(id: string, extra: Partial<EventHandler> = {}): EventHandler {
    return {id, driver: 'pkg.Notifier', driver_display_name: 'Notifier', display_name: '', enabled: true, params: {},
        ...extra}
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
})

describe('handlerRows', () => {
    it('sorts by a column, with ties by label', () => {
        const all = [
            handler('b', {params: {filter: {type: 'port-add'}}}),
            handler('c', {display_name: 'A', enabled: false}),
            handler('a', {driver_display_name: 'Logger', params: {filter: {type: 'value-change'}}})
        ]
        const ids = (...args: [Parameters<typeof handlerRows>[1]?, boolean?]): string[] =>
            handlerRows(all, ...args).map(r => r.id)
        expect(ids()).toEqual(['a', 'c', 'b'])
        expect(ids('events')).toEqual(['c', 'b', 'a'])
        expect(ids('driver')).toEqual(['a', 'c', 'b'])
        expect(ids('status', true)).toEqual(['c', 'a', 'b'])
    })
})

describe('the form', () => {
    const drivers = [driver({size: {type: 'number'}})]
    const saved = formValuesFrom(handler('h', {display_name: 'H', params: {size: 1}}), drivers)

    it('sends what the user filled in', () => {
        const values = {...emptyFormValues(), driver: 'pkg.Notifier', params: {}}
        expect(handlerForm.addBody(values, drivers))
            .toEqual({driver: 'pkg.Notifier', display_name: '', enabled: true, params: {}})
        expect(handlerForm.addBody({...values, id: 'h', enabled: false}, drivers))
            .toMatchObject({id: 'h', enabled: false})
        expect(handlerForm.patchBody({...saved, enabled: false}, saved, drivers))
            .toEqual({id: 'h', driver: 'pkg.Notifier', display_name: 'H', enabled: false})
    })

    it('goes from the form to JSON and back', () => {
        const json = handlerForm.inView(saved, true, drivers)
        expect(JSON.parse(json.json!)).toEqual(
            {id: 'h', display_name: 'H', driver: 'pkg.Notifier', params: {size: 1}, enabled: true}
        )
        const changed = handlerForm.withJSON(json, json.json!.replace('true', 'false'), drivers)
        expect(changed.enabled).toBe(false)
        expect(handlerForm.formValuesEqual(changed, saved, drivers)).toBe(false)
        const wrong = handlerForm.withJSON(json, json.json!.replace('true', '1'), drivers)
        expect(formErrors(wrong, drivers, saved)).toMatchObject({valid: false, problems: [{path: 'enabled'}]})
    })

    it('checks the id, which is optional and can\'t change later', () => {
        const idError = (id: string) => formErrors({...emptyFormValues(), id}, drivers).id
        expect(idError('')).toBeNull()
        expect(idError('kitchen.smoke-1')).toBeNull()
        expect(idError('my handler')).toContain('Only letters')
        expect(idError('drivers')).toContain('reserved')
        expect(formErrors(saved, drivers, saved)).toMatchObject({id: null, valid: true})
        expect(formErrors({...saved, id: 'other'}, drivers, saved))
            .toMatchObject({valid: false, problems: [{path: 'id'}]})
    })
})

describe('withFilterChoices', () => {
    const text: Attrdef = {type: 'union', variants: [{type: 'string'}, {type: 'list', items: {type: 'string'}}]}
    const ports = [{value: 'p1', display_name: 'One (p1)'}]

    it('offers ports and devices in the filter, and lets the user type others', () => {
        const filter: Attrdef = {type: 'object', properties: {
            type: text,
            port: {type: 'object', properties: {id: text}},
            slave: {type: 'object', properties: {name: text}}
        }}
        const [changed] = withFilterChoices([driver({filter, other: text})], ports, [{value: 's1'}])
        const {filter: result, other} = changed!.params!.properties!
        const one = {type: 'string', choices: ports, allowCustom: true}
        expect(result!.properties!.port!.properties!.id!.variants).toEqual([one, {type: 'list', items: one}])
        expect(result!.properties!.slave!.properties!.name!.variants![0]!.choices).toEqual([{value: 's1'}])
        expect(result!.properties!.type).toEqual(text)
        expect(other).toEqual(text)
    })

    it('leaves drivers without a filter as they are', () => {
        const broken = {...driver({}), params: null}
        const plain = driver({filter: {type: 'string'}})
        expect(withFilterChoices([broken, plain], ports, [])).toEqual([broken, plain])
    })
})
