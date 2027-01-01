import type {DeviceAttrs, DriverProfile, EventHandler, Peripheral, Port, SlaveDevice} from '@/api/types'

type Attrs = Record<string, unknown>
interface Transition {
    from?: unknown
    to?: unknown
}
interface FilterPart {
    id?: string | string[]
    name?: string | string[]
    value?: unknown
    value_transition?: Transition | null
    attrs?: Attrs
    has_attrs?: string[]
    attr_transitions?: Record<string, Transition>
}
type PartName = 'port' | 'device' | 'slave' | 'peripheral'
type Filter = {type?: string | string[]} & {[name in PartName]?: FilterPart | null}

/** What events are about, by the part of the filter for it. Those about this device have nothing to pick. */
export type Subject = 'port' | 'slave' | 'peripheral'

export function eventSubject(type: string): Subject | null {
    if (type === 'value-change' || type.startsWith('port-')) {
        return 'port'
    }

    return type.startsWith('slave-device-') ? 'slave' : type.startsWith('peripheral-') ? 'peripheral' : null
}

/** The filter of a handler, which its profile may give. */
function filterOf({params}: EventHandler, profile?: DriverProfile): Filter {
    return ({...profile?.params, ...params}.filter ?? {}) as Filter
}

/** The type of event to start with: the first one that the filter accepts. */
export function testType(handler: EventHandler, profile?: DriverProfile): string {
    const filter = filterOf(handler, profile)
    const [type] = [filter.type ?? []].flat()
    if (type) {
        return type
    }
    if (filter.port) {
        return filter.port.attr_transitions ? 'port-update' : 'value-change'
    }

    return filter.slave
        ? 'slave-device-update'
        : filter.peripheral
            ? 'peripheral-update'
            : filter.device ? 'device-update' : 'value-change'
}

/** The ids or names that the filter asks for, or none if any will do. */
export function testIds(subject: Subject, handler: EventHandler, profile?: DriverProfile): string[] {
    const part = filterOf(handler, profile)[subject]

    return [(subject === 'slave' ? part?.name : part?.id) ?? []].flat()
}

/** Whether something has the attributes that must exist for the filter. */
export function hasTestAttrs(
    subject: Subject, item: Port | SlaveDevice | Peripheral, handler: EventHandler, profile?: DriverProfile
): boolean {
    const attrs: Attrs = {...item, ...(subject === 'slave' ? (item as SlaveDevice).attrs : {})}

    return (filterOf(handler, profile)[subject]?.has_attrs ?? []).every(name => attrs[name] != null)
}

function otherNumber({value, choices, step, min, max}: Port): number {
    if (choices?.length) {
        return (choices.find(choice => choice.value !== value) ?? choices[0]!).value
    }
    if (typeof value !== 'number') {
        return min ?? 0
    }
    const by = step || 1
    const other = max == null || value + by <= max ? value + by : value - by

    return Number(other.toPrecision(12)) // without float noise
}

/** A value change to test with: to the first value that the filter accepts, else to one that the port hasn't now. */
function valueChange(port: Port, {value: accepted, value_transition: transition}: FilterPart): Attrs {
    const suits = (v: unknown): boolean => typeof v === port.type
    let value = [accepted, transition?.to].flat().find(suits)
    if (value === undefined) {
        value = port.type === 'number'
            ? otherNumber(port)
            : typeof transition?.from === 'boolean' ? !transition.from : !port.value
    }
    const oldValue = suits(transition?.from)
        ? transition!.from
        : port.value !== value
            ? port.value
            : port.type === 'boolean' ? !value : otherNumber(port)

    return {id: port.id, value, old_value: oldValue}
}

/** The attributes that the filter waits for, where the actual ones differ. */
function wantedAttrs(attrs: Attrs, {attrs: accepted, attr_transitions: transitions}: FilterPart): Attrs {
    const wanted: Attrs = {}
    for (const [name, value] of Object.entries(accepted ?? {})) {
        const values = [value].flat()
        if (values.length && !values.includes(attrs[name])) {
            wanted[name] = values[0]
        }
    }
    for (const [name, {from, to}] of Object.entries(transitions ?? {})) {
        if (to !== undefined) {
            wanted[name] = to
        }
        else if (typeof from === 'boolean') {
            wanted[name] = !from
        }
    }

    return wanted
}

/** Definitions of attributes are long, and nothing in an event handler uses them. */
function withoutDefinitions(attrs: Attrs): Attrs {
    return Object.fromEntries(Object.entries(attrs).filter(([name]) => name !== 'definitions'))
}

/** The params of an event to start with: the actual ones, changed to what the filter waits for. */
export function testParams(
    type: string, item: Port | SlaveDevice | Peripheral | DeviceAttrs | null, handler: EventHandler,
    profile?: DriverProfile
): Attrs {
    if (type === 'full-update' || !item) {
        return {}
    }
    const subject = eventSubject(type)
    const part = filterOf(handler, profile)[subject ?? 'device'] ?? {}
    if (type === 'value-change') {
        return valueChange(item as Port, part)
    }
    if (type.endsWith('-remove')) {
        return subject === 'slave'
            ? {name: item.name}
            : subject === 'port' ? {id: item.id, permanent: true} : {id: item.id}
    }

    if (type === 'port-rename') {
        return {id: item.id, new_id: `${String(item.id)}_new`}
    }

    const params = withoutDefinitions({...item})
    if (subject !== 'slave') {
        const value = subject === 'port' ? {value: [part.value ?? params.value].flat()[0]} : {}

        return {...params, ...value, ...wantedAttrs(params, part)}
    }

    // Filters see the attributes of a slave device together with what this device knows about it
    const attrs = withoutDefinitions(params.attrs as Attrs)
    const wanted = Object.entries(wantedAttrs({...params, ...attrs}, part))
    const isOwn = ([name]: [string, unknown]): boolean => name in attrs || !(name in params)

    return {
        ...params,
        ...Object.fromEntries(wanted.filter(entry => !isOwn(entry))),
        attrs: {...attrs, ...Object.fromEntries(wanted.filter(isOwn))}
    }
}
