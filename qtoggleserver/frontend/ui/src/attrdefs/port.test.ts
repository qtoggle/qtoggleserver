import {describe, expect, it} from 'vitest'

import type {Port} from '@/api/types'

import {fieldKind} from './build'
import {buildPortAttrdefs, provisioningNames, STD_PORT_ATTRDEFS, valueAttrdef} from './port'

function port(extra: Record<string, unknown> = {}): Port {
    return {id: 'p1', type: 'number', display_name: '', writable: true, enabled: true, value: 1, ...extra} as Port
}

const names = (p: Port): string[] => buildPortAttrdefs(p).map(e => e.name)
const groupStarts = (p: Port): string[] => {
    const entries = buildPortAttrdefs(p)
    return entries.filter((e, i) => e.def.group !== entries[i - 1]?.def.group).map(e => e.name)
}

describe('STD_PORT_ATTRDEFS', () => {
    it('gives every definition a group and an order', () => {
        expect(Object.values(STD_PORT_ATTRDEFS).every(def => def.group && def.order)).toBe(true)
    })

    it('has expressions as text areas and write retries as a slider with ticks', () => {
        expect(fieldKind(STD_PORT_ATTRDEFS.expression!)).toBe('textarea')
        expect(fieldKind(STD_PORT_ATTRDEFS.write_retry_count!)).toBe('slider')
        expect(STD_PORT_ATTRDEFS.write_retry_count!.ticks!.map(t => t.label))
            .toEqual(['off', '1', '2', '3', '5', '10', '20', '50', '100'])
    })

    it('shows last read as time ago', () => {
        expect(STD_PORT_ATTRDEFS.last_read!.valueToUI!(0)).toBe('(never)')
        expect(STD_PORT_ATTRDEFS.last_read!.valueToUI!(1700000000))
            .toMatch(/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d \(.+ ago\)$/)
    })
})

describe('buildPortAttrdefs', () => {
    it('shows only the attributes the port has, in groups', () => {
        const p = port({
            id: 'p1', enabled: true, online: true, type: 'number', display_name: 'P', writable: true, min: 0,
            max: 10, step: 1, integer: true, virtual: true, last_read: 1, expires: 0, expression: '',
            history_interval: 0, history_retention: 0
        })
        expect(names(p)).toEqual([
            'id', 'display_name', 'enabled', 'online', 'type', 'writable', 'last_read', 'expires', 'virtual',
            'min', 'max', 'integer', 'step', 'expression', 'history_interval', 'history_retention'
        ])
        expect(groupStarts(p)).toEqual(['id', 'min', 'expression', 'history_interval'])
    })

    it('hides the tag', () => {
        expect(names(port({tag: 'x'}))).not.toContain('tag')
        expect(names(port({tag: 'x', definitions: {tag: {type: 'string', common: true}}}))).not.toContain('tag')
    })

    it('shows only id and enabled for a disabled port', () => {
        const p = port({enabled: false, display_name: 'x', expression: '', online: false})
        expect(names(p)).toEqual(['id', 'enabled'])
    })

    it('shows common and showAnyway definitions even when the port lacks them', () => {
        const definitions = {
            a: {type: 'string', common: true},
            b: {type: 'string', showAnyway: true},
            c: {type: 'string', showAnyway: (attrs: Record<string, unknown>) => attrs.id === 'p1'},
            d: {type: 'string'}
        }
        const p = port({definitions})
        expect(names(p)).toEqual(expect.arrayContaining(['a', 'b', 'c']))
        expect(names(p)).not.toContain('d')
    })

    it('combines own definitions over the standard ones and puts those without a group last, in Other', () => {
        const p = port({
            display_name: 'x', zeta: 1, alpha: 2,
            definitions: {zeta: {type: 'number', display_name: 'Z', modifiable: true}, alpha: {type: 'number'},
                display_name: {max: 10}}
        })
        const entries = buildPortAttrdefs(p)
        expect(entries.map(e => e.name).slice(-2)).toEqual(['alpha', 'zeta'])
        expect(entries.slice(-2).map(e => e.def.group)).toEqual(['Other', 'Other'])
        const displayName = entries.find(e => e.name === 'display_name')!.def
        expect(displayName).toMatchObject({max: 10, modifiable: true, display_name: 'Display Name'})
    })

    it('places a custom group by its order', () => {
        const p = port({
            display_name: 'x', expression: '', pull_up: true,
            definitions: {pull_up: {type: 'boolean', group: 'input pins', order: 350}}
        })
        expect(groupStarts(p)).toEqual(['id', 'pull_up', 'expression'])
    })

    it('shows the slave\'s own copies as the master defines them, edited like the attribute they copy', () => {
        const p = port({
            expression: '', device_expression: '', device_device_expression: '', transform_write: '',
            history_interval: 0, device_history_interval: 0,
            definitions: {
                device_expression: {
                    type: 'string', display_name: 'Device Expression', group: 'Expressions', order: 430
                },
                device_device_expression: {
                    type: 'string', display_name: 'Device(2) Expression', group: 'Expressions', order: 431
                },
                device_history_interval: {type: 'number', group: 'History', order: 620}
            }
        })
        const entries = buildPortAttrdefs(p)
        const byName = Object.fromEntries(entries.map(e => [e.name, e.def]))
        const order = entries.map(e => e.name).filter(n => n.includes('expression') || n.startsWith('transform'))
        expect(order).toEqual(['expression', 'transform_write', 'device_expression', 'device_device_expression'])
        expect(fieldKind(byName.device_device_expression!)).toBe('textarea')
        expect(byName.device_history_interval!.choices).toBe(STD_PORT_ATTRDEFS.history_interval!.choices)
    })
})

describe('provisioningNames', () => {
    it('prefixes doubled attributes only', () => {
        const p = port({provisioning: ['expression', 'device_expression', 'history_interval', 'display_name', 'value']})
        expect(provisioningNames(p)).toEqual([
            'device_expression', 'device_device_expression', 'device_history_interval', 'display_name', 'value'
        ])
    })

    it('copes with no provisioning', () => {
        expect(provisioningNames(port())).toEqual([])
    })
})

describe('valueAttrdef', () => {
    it('uses Off/On buttons for a boolean', () => {
        expect(fieldKind(valueAttrdef(port({type: 'boolean'})))).toBe('buttons')
    })

    it('is writable only when the port is', () => {
        expect(valueAttrdef(port({writable: false})).modifiable).toBe(false)
        expect(valueAttrdef(port({writable: true})).modifiable).toBe(true)
    })

    it('takes the limits, the unit and the choices from the port', () => {
        const def = valueAttrdef(port({min: 0, max: 5, integer: true, step: 1, unit: 'V', choices: [{value: 1}]}))
        expect(def).toMatchObject({min: 0, max: 5, integer: true, step: 1, unit: 'V', choices: [{value: 1}]})
    })

    it('ignores integer when the port has a transform', () => {
        expect(valueAttrdef(port({integer: true})).integer).toBe(true)
        expect(valueAttrdef(port({integer: true, transform_write: '$'})).integer).toBe(false)
        expect(valueAttrdef(port({integer: true, transform_read: '$'})).integer).toBe(false)
    })

    it('makes a slider of a small writable range', () => {
        expect(fieldKind(valueAttrdef(port({min: 0, max: 10, integer: true})))).toBe('slider')
        expect(fieldKind(valueAttrdef(port({min: 0, max: 10, integer: true, writable: false})))).toBe('number')
    })
})
