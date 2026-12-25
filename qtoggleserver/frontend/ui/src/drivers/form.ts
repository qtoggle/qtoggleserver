import type {Driver} from '@/api/endpoints'
import {fieldErrors, validateAttr} from '@/attrdefs/build'
import {nestedFromUI, nestedToUI, newUIValue, parseJSON} from '@/attrdefs/nested'
import type {Problem} from '@/attrdefs/problems'
import {fieldProblems, shapeProblem} from '@/attrdefs/problems'
import type {Attrdef, FieldErrors} from '@/attrdefs/types'
import {strings} from '@/strings'
import {deepEqual} from '@/utils/deep-equal'
import {formatText} from '@/utils/format'

const F = strings.drivers

export const MAX_DISPLAY_NAME = 64

/** What the server accepts as an id, and as the name of a peripheral. */
export const ID_RE = /^[a-zA-Z_][a-zA-Z0-9_.-]{0,63}$/

/** A param as its field holds it, with the definition that the field had. */
interface KeptParam {
    def: Attrdef
    value: unknown
}

/** What the add and edit forms of all kinds of drivers have, all as the user types it. */
export interface DriverFormValues {
    displayName: string
    /** The path of the driver. */
    driver: string
    /** The driver is given by its path, rather than picked from the list. */
    custom: boolean
    /** What the fields of the params hold, or a JSON text when the driver has no definitions for them. */
    params: unknown
    /** The params of drivers picked before that this one doesn't take, in case that another one does. */
    kept: Record<string, KeptParam>
    /** The text of the JSON view, or null in the form view. While it has errors, the rest is as it was before them. */
    json: string | null
    /** It is not on the server yet. */
    isNew: boolean
    /** The id of what this is a copy of, which has the secrets that the user doesn't see. */
    copyOf?: string
}

/** The values that are not in the JSON view. */
type FormState = 'kept' | 'json' | 'isNew' | 'copyOf'

/** What the server tells about something that a driver runs, such as a peripheral. */
export interface DriverItem {
    display_name: string
    driver: string
    params: Record<string, unknown>
}

/** What the server shows instead of a sensitive param; sending it back keeps the saved value. */
const HIDDEN = 'set'

/** The definition of params that the UI knows nothing about, which are edited as one JSON text. */
const UNKNOWN_PARAMS: Attrdef = {}

export function findDriver(drivers: Driver[], path: string): Driver | undefined {
    return drivers.find(({driver}) => driver === path)
}

/** The definition of the params, as an object, or one without a type for a driver that has none. */
export function paramsDef(
    {driver, custom}: Pick<DriverFormValues, 'driver' | 'custom'>, drivers: Driver[]
): Attrdef {
    return (!custom && findDriver(drivers, driver)?.params) || UNKNOWN_PARAMS
}

export function emptyDriverValues(): DriverFormValues {
    return {displayName: '', driver: '', custom: false, params: '', kept: {}, json: null, isNew: true}
}

export function driverValuesFrom(item: DriverItem, drivers: Driver[]): DriverFormValues {
    const {driver} = item
    const custom = !findDriver(drivers, driver)

    return {
        displayName: item.display_name || '',
        driver,
        custom,
        params: nestedToUI(paramsDef({driver, custom}, drivers), item.params ?? {}),
        kept: {},
        json: null,
        isNew: false
    }
}

/** What the form for adding starts with for a copy, given the values of the original. */
export function copiedValues<V extends DriverFormValues>(original: V, id: string): V {
    return {...original, isNew: true, copyOf: id}
}

/** The names of saved params that the driver doesn't take, such as after an upgrade. */
export function unknownParams(item: DriverItem, drivers: Driver[]): string[] {
    const {properties} = findDriver(drivers, item.driver)?.params ?? {}

    return properties ? Object.keys(item.params ?? {}).filter(name => !Object.hasOwn(properties, name)) : []
}

/** The params to send for what the fields hold, or undefined for a text that is not a JSON object. */
export function paramsFrom(def: Attrdef, params: unknown): Record<string, unknown> | undefined {
    if (def.type) {
        return nestedFromUI(def, params, HIDDEN) as Record<string, unknown>
    }
    const parsed = parseParams(String(params))

    return 'value' in parsed ? parsed.value : undefined
}

/** Remember the params before the driver changes. */
function keepParams({params, kept}: DriverFormValues, def: Attrdef): Record<string, KeptParam> {
    if (def.properties) {
        const {properties} = def
        const own = Object.entries(params as Record<string, unknown>)
            .map(([name, value]) => [name, {def: properties[name] ?? {}, value}])

        return {...kept, ...Object.fromEntries(own)}
    }

    return Object.fromEntries(Object.entries(paramsFrom(def, params) ?? {}).map(([name, value]) => {
        const old = Object.hasOwn(kept, name) ? kept[name] : undefined
        const same = old && deepEqual(nestedFromUI(old.def, old.value, HIDDEN), value)

        return [name, same ? old : {def: {}, value: nestedToUI({}, value)}]
    }))
}

function holdsSecret(def: Attrdef): boolean {
    return !!def.sensitive || [
        def.items, def.values, ...(def.variants ?? []), ...Object.values(def.properties ?? {})
    ].some(inner => !!inner && holdsSecret(inner))
}

/** A kept param as a field with another definition holds it, or undefined if it doesn't fit there. */
function fittingValue(name: string, def: Attrdef, old: KeptParam): unknown {
    if (deepEqual(old.def, def)) {
        return old.value
    }
    // Secrets don't go to another kind of param
    if (holdsSecret(old.def) || holdsSecret(def)) {
        return undefined
    }
    const value = nestedToUI(def, nestedFromUI(old.def, old.value))

    // Only values inside an object are checked for their type
    return fieldErrors({type: 'object', properties: {[name]: def}}, {[name]: value}) ? undefined : value
}

/** Split the kept params into those that a driver takes too and the rest. */
function takeParams(
    def: Attrdef, kept: Record<string, KeptParam>
): Pick<DriverFormValues, 'kept'> & {params: Record<string, unknown>} {
    const params = newUIValue(def) as Record<string, unknown>
    const rest = {...kept}
    for (const [name, inner] of Object.entries(def.properties ?? {})) {
        const old = Object.hasOwn(kept, name) ? kept[name] : undefined
        const value = old && fittingValue(name, inner, old)
        if (value !== undefined) {
            params[name] = value
            delete rest[name]
        }
    }

    return {params, kept: rest}
}

/** The values after another driver is picked, or after its path is typed. */
export function withDriver<V extends DriverFormValues>(
    values: V, driver: string, custom: boolean, drivers: Driver[]
): V {
    const oldDef = paramsDef(values, drivers)
    const def = paramsDef({driver, custom}, drivers)
    if (!def.type && !oldDef.type) {
        return {...values, driver, custom}
    }

    const kept = keepParams(values, oldDef)
    if (def.type) {
        return {...values, driver, custom, ...takeParams(def, kept)}
    }
    const params = paramsFrom(oldDef, values.params) ?? {}

    return {...values, driver, custom, kept, params: Object.keys(params).length ? nestedToUI(def, params) : ''}
}

function sameParams(a: DriverFormValues, b: DriverFormValues, drivers: Driver[]): boolean {
    const [paramsA, paramsB] = [a, b].map(values => paramsFrom(paramsDef(values, drivers), values.params))

    return paramsA && paramsB ? deepEqual(paramsA, paramsB) : a.params === b.params
}

export type ParamsResult = {value: Record<string, unknown>} | {error: string}

/** Empty text means no parameters. The server only accepts an object. */
export function parseParams(text: string): ParamsResult {
    if (!text.trim()) {
        return {value: {}}
    }
    const value = parseJSON(text)
    if (value === undefined) {
        return {error: strings.attrdefs.validation.json}
    }

    return value && typeof value === 'object' && !Array.isArray(value)
        ? {value: value as Record<string, unknown>}
        : {error: F.paramsNotObject}
}

/** Where a JSON text is broken, for browsers that tell. */
function syntaxProblem(text: string): Problem {
    let line = ''
    try {
        JSON.parse(text)
    }
    catch (e) {
        const [, found, position] = /line (\d+)|position (\d+)/.exec(String(e)) ?? []
        line = found ?? (position ? String(text.slice(0, Number(position)).split('\n').length) : '')
    }
    const {syntax, line: lineText} = strings.attrdefs.problems

    return {path: line && formatText(lineText, {line}), message: syntax}
}

/** What is wrong with the fields that all kinds of drivers have. */
export interface DriverFormErrors {
    driver: string | null
    params: FieldErrors | null
    /** All errors one by one, and those of a JSON text that the fields can't show. */
    problems: Problem[]
    valid: boolean
}

/** What only one kind of driver has, such as peripherals. */
export interface DriverKind<V extends DriverFormValues> {
    /** The definitions of its own fields, as in the JSON view. */
    defs: Record<string, Attrdef>
    /** All fields as the server takes them, given those that all kinds have. */
    toJSON: (values: V, common: Record<string, unknown>) => Record<string, unknown>
    /** Its own fields, from what the server gives. */
    fromJSON: (json: Record<string, unknown>) => Omit<V, keyof DriverFormValues>
}

/** How a form turns what the user types into what the server takes, and back. */
export interface DriverFormLogic<V extends DriverFormValues> {
    formValuesEqual: (a: V, b: V, drivers: Driver[]) => boolean
    /** The values after the text of the JSON view changes. The fields follow it for as long as they can show it. */
    withJSON: (values: V, json: string, drivers: Driver[]) => V
    /** The same values in the JSON view or in the form view. */
    inView: (values: V, json: boolean, drivers: Driver[]) => V
    /** Whether another view can't show the values as they are, since their JSON has errors. */
    hasBrokenJSON: (values: V, drivers: Driver[]) => boolean
    /**
     * What is wrong with the fields, given the problems with the own ones. Params that are the same as in `saved` don't
     * stop the others from being applied, since the server doesn't check them again.
     */
    driverErrors: (values: V, drivers: Driver[], own: Problem[], saved?: V) => DriverFormErrors
    /** The body for adding, with values that passed the checks. */
    addBody: (values: V, drivers: Driver[]) => Record<string, unknown>
    /** The body for a change. Params that stay the same are left out, as the form may not show all of them. */
    patchBody: (values: V, saved: V, drivers: Driver[]) => Record<string, unknown>
}

export function driverFormLogic<V extends DriverFormValues>(kind: DriverKind<V>): DriverFormLogic<V> {
    function toJSON(values: V, drivers: Driver[]): Record<string, unknown> {
        return kind.toJSON(values, {
            display_name: values.displayName,
            driver: values.driver.trim(),
            params: paramsFrom(paramsDef(values, drivers), values.params) ?? {}
        })
    }

    /** The values that the text of the JSON view stands for, or what keeps the form from showing them. */
    function readJSON(
        text: string, drivers: Driver[], {isNew, copyOf}: V
    ): {values: Omit<V, FormState>} | {problems: Problem[]} {
        const json = parseJSON(text) as Record<string, unknown> | undefined
        if (json === undefined) {
            return {problems: [syntaxProblem(text)]}
        }
        const driver = typeof json?.driver === 'string' ? json.driver : ''
        const custom = !!driver && !findDriver(drivers, driver)
        const def = paramsDef({driver, custom}, drivers)
        const problem = shapeProblem({type: 'object', properties: {
            ...kind.defs, display_name: {type: 'string'}, driver: {type: 'string'},
            params: def.type ? def : {type: 'object', values: {}}
        }}, json, '', isNew && copyOf === undefined ? HIDDEN : undefined)
        if (problem) {
            return {problems: [problem]}
        }
        const common: Omit<DriverFormValues, FormState> = {
            displayName: json.display_name as string | undefined ?? '',
            driver,
            custom,
            params: nestedToUI(def, json.params ?? {}, HIDDEN)
        }

        return {values: {...common, ...kind.fromJSON(json)} as Omit<V, FormState>}
    }

    function formValuesEqual(a: V, b: V, drivers: Driver[]): boolean {
        if (a.json !== null && 'problems' in readJSON(a.json, drivers, a)) {
            return deepEqual(parseJSON(a.json), toJSON(b, drivers))
        }

        return a.displayName === b.displayName && a.driver === b.driver && a.custom === b.custom &&
            deepEqual(kind.toJSON(a, {}), kind.toJSON(b, {})) && sameParams(a, b, drivers)
    }

    return {
        formValuesEqual,

        withJSON(values, json, drivers) {
            const read = readJSON(json, drivers, values)

            return 'values' in read ? {...values, ...read.values, json} : {...values, json}
        },

        inView: (values, json, drivers) => (
            {...values, json: json ? JSON.stringify(toJSON(values, drivers), null, 4) : null}
        ),

        hasBrokenJSON: (values, drivers) => (
            values.json === null
                ? paramsFrom(paramsDef(values, drivers), values.params) === undefined
                : 'problems' in readJSON(values.json, drivers, values)
        ),

        driverErrors(values, drivers, own, saved) {
            const def = paramsDef(values, drivers)
            const driver = values.driver.trim() ? null : strings.attrdefs.validation.required
            let params: FieldErrors | null = null
            if (def.type) {
                params = fieldErrors(def, values.params)
            }
            else {
                const parsed = parseParams(String(values.params))
                params = 'error' in parsed ? {message: parsed.error} : null
            }
            const displayName = validateAttr({type: 'string', max: MAX_DISPLAY_NAME}, values.displayName)
            const read = values.json === null ? null : readJSON(values.json, drivers, values)
            if (read && 'problems' in read) {
                return {driver, params, problems: read.problems, valid: false}
            }
            const problems = [
                ...own,
                ...fieldProblems({}, null, displayName ? {message: displayName} : null, 'display_name'),
                ...fieldProblems({}, null, driver ? {message: driver} : null, 'driver'),
                ...fieldProblems(def, values.params, params, 'params')
            ]
            const unchanged = !!saved && saved.driver === values.driver && sameParams(values, saved, drivers)

            return {
                driver, params, problems, valid: !own.length && !displayName && !driver && (!params || unchanged)
            }
        },

        addBody: (values, drivers) => (
            {...toJSON(values, drivers), ...(values.copyOf === undefined ? {} : {copy_of: values.copyOf})}
        ),

        patchBody(values, saved, drivers) {
            const {params, ...body} = toJSON(values, drivers)

            return values.driver === saved.driver && sameParams(values, saved, drivers) ? body : {...body, params}
        }
    }
}
