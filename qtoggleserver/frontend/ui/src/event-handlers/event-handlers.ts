import type {Driver} from '@/api/endpoints'
import type {DriverProfile, EventHandler} from '@/api/types'
import type {AttrChoice, Attrdef} from '@/attrdefs/types'
import {copiedValues, driverFormLogic, driverValuesFrom, emptyDriverValues} from '@/drivers/form'
import type {DriverFormValues} from '@/drivers/form'
import {sortRows} from '@/drivers/rows'
import type {DriverRow, DriverSortKey, DriverStatus} from '@/drivers/rows'
import {collator} from '@/ports/devices'
import {strings} from '@/strings'

/** Two parts, so that it can't be the address of an event handler. */
export const ADD_PATH = '/event-handlers/add/new'

export function handlerPath(id: string): string {
    return `/event-handlers/${encodeURIComponent(id)}`
}

const t = strings.eventHandlers

/** Ids of handlers are random, so users don't get to see them. */
export function handlerLabel(handler: Pick<EventHandler, 'display_name' | 'driver_display_name'>): string {
    return handler.display_name || handler.driver_display_name
}

export function handlerStatus(handler: EventHandler): DriverStatus {
    if (handler.error) {
        return 'unavailable'
    }

    return handler.enabled ? 'online' : 'disabled'
}

/** The events that a handler reacts to, going by the filter that most drivers have. Its profile may give that. */
export function eventsText({params}: EventHandler, profile?: DriverProfile): string {
    const type = ({...profile?.params, ...params}.filter as {type?: string | string[]} | null | undefined)?.type
    if (!type) {
        return t.allEvents
    }

    return [type].flat().map(name => t.eventTypes[name] ?? name).join(', ')
}

export interface HandlerRow extends DriverRow {
    events: string
}

export type HandlerSortKey = DriverSortKey | 'events'

export function handlerRows(
    handlers: EventHandler[], profiles: Record<string, DriverProfile>, key: HandlerSortKey = 'label',
    descending = false
): HandlerRow[] {
    const rows = handlers.map(h => ({
        id: h.id, label: handlerLabel(h), driver: h.driver, driverName: h.driver_display_name,
        status: handlerStatus(h),
        // A missing driver hides all params, also the filter
        events: h.error ? '' : eventsText(h, profiles[h.profile_id ?? ''])
    }))

    return sortRows(rows, key, descending, (a, b) => collator.compare(a.events, b.events))
}

/** The fields of the add and edit forms, all as the user types them. */
export interface HandlerFormValues extends DriverFormValues {
    enabled: boolean
}

export function emptyFormValues(): HandlerFormValues {
    return {...emptyDriverValues(), enabled: true}
}

export function formValuesFrom(handler: EventHandler, drivers: Driver[]): HandlerFormValues {
    return {...driverValuesFrom(handler, drivers), enabled: handler.enabled}
}

/** What the form for adding starts with to duplicate a handler. */
export function copyOfHandler(handler: EventHandler, drivers: Driver[]): HandlerFormValues {
    return copiedValues(formValuesFrom(handler, drivers), handler.id)
}

export const handlerForm = driverFormLogic<HandlerFormValues>({
    hasProfile: true,
    defs: {enabled: {type: 'boolean'}},
    toJSON: ({enabled}, common) => ({...common, enabled}),
    fromJSON: json => ({enabled: json.enabled as boolean | undefined ?? true})
})

/** Change the definition at `path`, a list of property names. Without one there, all stays as it is. */
function changeAt(def: Attrdef, path: string[], change: (def: Attrdef) => Attrdef): Attrdef {
    const [name, ...rest] = path
    if (name === undefined) {
        return change(def)
    }
    const inner = def.properties?.[name]

    return inner ? {...def, properties: {...def.properties, [name]: changeAt(inner, rest, change)}} : def
}

/** Let the user pick among `choices` or type another text, for a single one or for a list of them. */
function withChoices(choices: AttrChoice[]): (def: Attrdef) => Attrdef {
    return function add(def): Attrdef {
        switch (def.type) {
            case 'string':
                return {...def, choices, allowCustom: true}
            case 'list':
                return def.items ? {...def, items: add(def.items)} : def
            case 'union':
                return {...def, variants: def.variants?.map(add)}
            default:
                return def
        }
    }
}

/**
 * The drivers, whose filters offer the known ports, devices and peripherals. The server tells only that these are
 * texts, so the UI recognizes them by their place.
 */
export function withFilterChoices(
    drivers: Driver[], ports: AttrChoice[], devices: AttrChoice[], peripherals: AttrChoice[]
): Driver[] {
    return drivers.map((driver) => {
        if (!driver.params) {
            return driver
        }
        let {params} = driver
        params = changeAt(params, ['filter', 'port', 'id'], withChoices(ports))
        params = changeAt(params, ['filter', 'slave', 'name'], withChoices(devices))
        params = changeAt(params, ['filter', 'peripheral', 'id'], withChoices(peripherals))

        return {...driver, params}
    })
}
