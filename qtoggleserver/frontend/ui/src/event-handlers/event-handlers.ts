import type {Driver} from '@/api/endpoints'
import type {EventHandler} from '@/api/types'
import type {AttrChoice, Attrdef} from '@/attrdefs/types'
import {ID_RE, copiedValues, driverFormLogic, driverValuesFrom, emptyDriverValues} from '@/drivers/form'
import type {DriverFormErrors, DriverFormValues} from '@/drivers/form'
import {sortRows} from '@/drivers/rows'
import type {DriverRow, DriverSortKey} from '@/drivers/rows'
import {collator} from '@/ports/devices'
import {strings} from '@/strings'

/** Two parts, so that it can't be the address of an event handler. */
export const ADD_PATH = '/event-handlers/add/new'

export function handlerPath(id: string): string {
    return `/event-handlers/${encodeURIComponent(id)}`
}

const t = strings.eventHandlers

/** The server lists the drivers at this address. */
const RESERVED_ID = 'drivers'

export function handlerLabel(handler: Pick<EventHandler, 'id' | 'display_name'>): string {
    return handler.display_name || handler.id
}

export function handlerStatus(handler: EventHandler): 'online' | 'disabled' {
    return handler.enabled ? 'online' : 'disabled'
}

/** The events that a handler reacts to, going by the filter that most drivers have. */
export function eventsText({params}: EventHandler): string {
    const type = (params?.filter as {type?: string | string[]} | null | undefined)?.type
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
    handlers: EventHandler[], key: HandlerSortKey = 'label', descending = false
): HandlerRow[] {
    const rows = handlers.map(h => ({
        id: h.id, label: handlerLabel(h), driver: h.driver, driverName: h.driver_display_name,
        status: handlerStatus(h), events: eventsText(h)
    }))

    return sortRows(rows, key, descending, (a, b) => collator.compare(a.events, b.events))
}

/** The fields of the add and edit forms, all as the user types them. */
export interface HandlerFormValues extends DriverFormValues {
    id: string
    enabled: boolean
}

export function emptyFormValues(): HandlerFormValues {
    return {...emptyDriverValues(), id: '', enabled: true}
}

export function formValuesFrom(handler: EventHandler, drivers: Driver[]): HandlerFormValues {
    return {...driverValuesFrom(handler, drivers), id: handler.id, enabled: handler.enabled}
}

/** What the form for adding starts with to duplicate a handler. It has all but the id, which can't be the same. */
export function copyOfHandler(handler: EventHandler, drivers: Driver[]): HandlerFormValues {
    return {...copiedValues(formValuesFrom(handler, drivers), handler.id), id: ''}
}

export const handlerForm = driverFormLogic<HandlerFormValues>({
    defs: {id: {type: 'string'}, enabled: {type: 'boolean'}},
    // Without an id, the server makes one
    toJSON: ({id, enabled}, common) => ({...(id ? {id} : {}), ...common, enabled}),
    fromJSON: json => ({
        id: json.id as string | undefined ?? '',
        enabled: json.enabled as boolean | undefined ?? true
    })
})

export interface HandlerFormErrors extends DriverFormErrors {
    id: string | null
}

function validateId(id: string, savedId: string | undefined): string | null {
    if (savedId !== undefined) {
        return id === savedId ? null : t.form.idFixed
    }
    if (!id) {
        return null
    }

    return !ID_RE.test(id) ? strings.drivers.idInvalid : id === RESERVED_ID ? t.form.idReserved : null
}

export function formErrors(
    values: HandlerFormValues, drivers: Driver[], saved?: HandlerFormValues
): HandlerFormErrors {
    const id = validateId(values.id, saved?.id)

    return {id, ...handlerForm.driverErrors(values, drivers, id ? [{path: 'id', message: id}] : [], saved)}
}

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
 * The drivers, whose filters offer the known ports and devices. The server tells only that these are texts, so the UI
 * recognizes them by their place.
 */
export function withFilterChoices(drivers: Driver[], ports: AttrChoice[], devices: AttrChoice[]): Driver[] {
    return drivers.map((driver) => {
        if (!driver.params) {
            return driver
        }
        let {params} = driver
        params = changeAt(params, ['filter', 'port', 'id'], withChoices(ports))
        params = changeAt(params, ['filter', 'slave', 'name'], withChoices(devices))

        return {...driver, params}
    })
}
