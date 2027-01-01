import type {Driver} from '@/api/endpoints'
import type {DriverProfile} from '@/api/types'
import {fieldErrors, validateAttr} from '@/attrdefs/build'
import {
    HIDDEN, holdsMask, holdsSecret, nestedFromUI, nestedToUI, newUIValue, parseJSON
} from '@/attrdefs/nested'
import type {Problem} from '@/attrdefs/problems'
import {fieldProblems, shapeProblem} from '@/attrdefs/problems'
import type {Attrdef, FieldErrors} from '@/attrdefs/types'
import {strings} from '@/strings'
import {deepEqual} from '@/utils/deep-equal'
import {formatText} from '@/utils/format'
import {mergeChanges} from '@/utils/merge'

const F = strings.drivers

export const MAX_DISPLAY_NAME = 64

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
    /** The id of the profile, which gives the params that are not here. */
    profileId: string | null
    /**
     * The params that were dropped when another driver or profile was picked, in case that the next one leaves room for
     * them.
     */
    kept: Record<string, KeptParam>
    /** What the server has, if anything: the profile, and the names of the own params. */
    saved: {profileId: string | null, own: string[]} | null
    /** The text of the JSON view, or null in the form view. While it has errors, the rest is as it was before them. */
    json: string | null
    /** It is not on the server yet. */
    isNew: boolean
    /** The id of what this is a copy of, which has the secrets that the user doesn't see. */
    copyOf?: string
}

/** The values that are not in the JSON view. */
type FormState = 'kept' | 'saved' | 'json' | 'isNew' | 'copyOf'

/** What the server tells about something that a driver runs, such as a peripheral. */
export interface DriverItem {
    display_name: string
    driver: string
    /** Only for what can use profiles. */
    profile_id?: string | null
    params: Record<string, unknown>
}

/** A driver, with the profiles that there are for it. */
export interface ProfiledDriver extends Driver {
    profiles?: DriverProfile[]
}

/** The definition of params that the UI knows nothing about, which are edited as one JSON text. */
const UNKNOWN_PARAMS: Attrdef = {}

export function findDriver(drivers: ProfiledDriver[], path: string): ProfiledDriver | undefined {
    return drivers.find(({driver}) => driver === path)
}

/** The profiles that can be picked, which are those of the driver. */
export function availableProfiles(
    {driver, custom}: Pick<DriverFormValues, 'driver' | 'custom'>, drivers: ProfiledDriver[]
): DriverProfile[] {
    return (!custom && findDriver(drivers, driver)?.profiles) || []
}

/** The definition of the params, with what the profile gives. It must have a value for those that are overridden. */
function withInherited(def: Attrdef, profile: DriverProfile, params: unknown): Attrdef {
    const given = nestedToUI(def, profile.params) as Record<string, unknown>
    const properties = Object.fromEntries(Object.entries(def.properties ?? {}).map(([name, inner]) => [
        name,
        Object.hasOwn(given, name)
            ? {...inner, required: Object.hasOwn(Object(params), name), inherited: {value: given[name]}}
            : inner
    ]))

    return {...def, properties}
}

/** The definition of the params, as an object, or one without a type for a driver that has none. */
export function paramsDef(
    values: Pick<DriverFormValues, 'driver' | 'custom' | 'profileId' | 'params'>, drivers: Driver[]
): Attrdef {
    const def = (!values.custom && findDriver(drivers, values.driver)?.params) || UNKNOWN_PARAMS
    const profile = availableProfiles(values, drivers).find(({id}) => id === values.profileId)

    return def.type && profile ? withInherited(def, profile, values.params) : def
}

export function emptyDriverValues(): DriverFormValues {
    return {
        displayName: '', driver: '', custom: false, profileId: null, params: '', kept: {}, saved: null, json: null,
        isNew: true
    }
}

export function driverValuesFrom(item: DriverItem, drivers: Driver[]): DriverFormValues {
    const {driver, profile_id: profileId = null, params = {}} = item
    const custom = !findDriver(drivers, driver)

    return {
        displayName: item.display_name || '',
        driver,
        custom,
        profileId,
        params: nestedToUI(paramsDef({driver, custom, profileId, params}, drivers), params),
        kept: {},
        saved: {profileId, own: Object.keys(params)},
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

/** The params without the overridden ones that have no value yet, which JSON can't show. */
function withoutEmptyOverrides(params: unknown): unknown {
    return params && typeof params === 'object'
        ? Object.fromEntries(Object.entries(params).filter(([, value]) => value !== undefined))
        : params
}

/** Remember the params before the driver or the profile changes. */
function keepParams({params, kept}: DriverFormValues, def: Attrdef): Record<string, KeptParam> {
    if (def.properties) {
        const {properties} = def
        const own = Object.entries(withoutEmptyOverrides(params) as Record<string, unknown>)
            .map(([name, value]) => [name, {def: properties[name] ?? {}, value}])

        return {...kept, ...Object.fromEntries(own)}
    }

    return Object.fromEntries(Object.entries(paramsFrom(def, params) ?? {}).map(([name, value]) => {
        const old = Object.hasOwn(kept, name) ? kept[name] : undefined
        const same = old && deepEqual(nestedFromUI(old.def, old.value, HIDDEN), value)

        return [name, same ? old : {def: {}, value: nestedToUI({}, value)}]
    }))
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

/**
 * What the saved profile gives, for a form that no longer uses it. The server knows the secrets among them, and takes
 * them from there.
 */
function savedProfileParams(values: DriverFormValues, drivers: Driver[]): Record<string, unknown> {
    const {saved} = values
    if (!saved) {
        return {}
    }
    const {properties = {}} = paramsDef({...values, profileId: saved.profileId, params: {}}, drivers)

    return Object.fromEntries(Object.entries(properties)
        .flatMap(([name, {inherited}]) => inherited ? [[name, inherited.value]] : []))
}

/** Like `takeParams()`, for a form without a profile. The params that the saved one gives become own ones. */
function takeOwnParams(
    values: DriverFormValues, def: Attrdef, kept: Record<string, KeptParam>, drivers: Driver[]
): ReturnType<typeof takeParams> {
    const taken = takeParams(def, kept)
    const start = newUIValue(def) as Record<string, unknown>
    // What only has a starting value is not a choice of the user, but comes from a profile or a driver without it
    const chosen = (name: string): boolean => Object.hasOwn(kept, name) && !Object.hasOwn(taken.kept, name) &&
        (!!values.saved?.own.includes(name) || !deepEqual(taken.params[name], start[name]))
    const given = Object.entries(savedProfileParams(values, drivers)).filter(([name]) => !chosen(name))

    return {...taken, params: {...taken.params, ...Object.fromEntries(given)}}
}

/** The values after another driver is picked, or after its path is typed. The profile was for the old one. */
export function withDriver<V extends DriverFormValues>(
    old: V, driver: string, custom: boolean, drivers: Driver[]
): V {
    const values = {...old, profileId: null}
    const oldDef = paramsDef(values, drivers)
    const def = paramsDef({...values, driver, custom}, drivers)
    if (!def.type && !oldDef.type) {
        return {...values, driver, custom}
    }

    const kept = keepParams(values, oldDef)
    if (def.type) {
        const next = {...values, driver, custom}

        return {...next, ...takeOwnParams(next, def, kept, drivers)}
    }
    const params = paramsFrom(oldDef, values.params) ?? {}

    return {...values, driver, custom, kept, params: Object.keys(params).length ? nestedToUI(def, params) : ''}
}

/**
 * The values after another profile is picked, or none. Own params stay and override those of the profile, but not those
 * that are the same, nor what a form starts with. Without a profile, the values of the saved one stay as own ones.
 */
export function withProfile<V extends DriverFormValues>(values: V, profileId: string | null, drivers: Driver[]): V {
    const def = paramsDef({...values, profileId: null}, drivers)
    if (!def.type) {
        return {...values, profileId}
    }
    const own = keepParams(values, def)
    if (profileId === null) {
        return {...values, profileId, ...takeOwnParams(values, def, own, drivers)}
    }
    // Those that came from the saved profile, and that the user hasn't changed, don't override another one
    if (values.profileId === null) {
        for (const [name, value] of Object.entries(savedProfileParams(values, drivers))) {
            if (Object.hasOwn(own, name) && !values.saved?.own.includes(name) && deepEqual(own[name]!.value, value)) {
                delete own[name]
            }
        }
    }
    const {params, kept} = takeParams(def, own)
    const start = newUIValue(def) as Record<string, unknown>
    const before = paramsDef(values, drivers).properties ?? {}
    const given = paramsDef({...values, profileId, params}, drivers).properties ?? {}
    for (const [name, value] of Object.entries(params)) {
        const inherited = given[name]?.inherited
        if (!inherited) {
            continue
        }
        // One that is saved, or that overrides the last profile, was set by the user
        const starting = !Object.hasOwn(own, name) ||
            (!before[name]?.inherited && !values.saved?.own.includes(name))
        const untouched = starting && deepEqual(value, start[name])
        const [sent, theirs] = [value, inherited.value].map(v => nestedFromUI(def.properties![name]!, v, HIDDEN))
        // Two hidden secrets may differ
        const same = deepEqual(sent, theirs) && !holdsMask(def.properties![name]!, value)
        if (untouched || same) {
            delete params[name]
            if (!untouched) {
                kept[name] = own[name]!
            }
        }
    }

    return {...values, profileId, params, kept}
}

/** Bring what changed on the server, from `base` to `next`, into the values that the user is editing. */
export function withServerChanges<V extends DriverFormValues>(
    values: V, base: V, next: V
): {values: V, conflict: boolean} {
    // The user edits none of these
    const {kept, saved, json, isNew, copyOf} = values
    const state = {kept, saved, json, isNew, copyOf}
    const split = ({driver, custom, profileId, params, ...own}: V) => (
        {own: {...own, ...state}, setup: {driver, custom, profileId, params}}
    )
    const sameDriver = [values, next].every(v => v.driver === base.driver && v.custom === base.custom)
    const {value, conflict} = mergeChanges(split(base), split(values), split(next), part => (
        // The params of two drivers don't mix, nor do the variants of a union
        'variant' in part || (!sameDriver && 'params' in part)
    ))

    return {values: {...values, ...value.own, ...value.setup, saved: next.saved}, conflict}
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
    profile: string | null
    params: FieldErrors | null
    /** All errors one by one, and those of a JSON text that the fields can't show. */
    problems: Problem[]
    valid: boolean
}

/** What only one kind of driver has, such as peripherals. */
export interface DriverKind<V extends DriverFormValues> {
    /** It can use a profile. */
    hasProfile: boolean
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
            ...(kind.hasProfile ? {profile_id: values.profileId} : {}),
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
        const profileId = typeof json?.profile_id === 'string' ? json.profile_id : null
        const def = paramsDef({driver, custom, profileId, params: json?.params}, drivers)
        const problem = shapeProblem({type: 'object', properties: {
            ...kind.defs, display_name: {type: 'string'}, driver: {type: 'string'},
            ...(kind.hasProfile ? {profile_id: {type: 'string', nullable: true}} : {}),
            params: def.type ? def : {type: 'object', values: {}}
        }}, json, '', isNew && copyOf === undefined ? HIDDEN : undefined)
        if (problem) {
            return {problems: [problem]}
        }
        const common: Omit<DriverFormValues, FormState> = {
            displayName: json.display_name as string | undefined ?? '',
            driver,
            custom,
            profileId,
            params: nestedToUI(def, json.params ?? {}, HIDDEN)
        }

        return {values: {...common, ...kind.fromJSON(json)} as Omit<V, FormState>}
    }

    function formValuesEqual(a: V, b: V, drivers: Driver[]): boolean {
        if (a.json !== null && 'problems' in readJSON(a.json, drivers, a)) {
            return deepEqual(parseJSON(a.json), toJSON(b, drivers))
        }

        return a.displayName === b.displayName && a.driver === b.driver && a.custom === b.custom &&
            a.profileId === b.profileId && deepEqual(kind.toJSON(a, {}), kind.toJSON(b, {})) &&
            sameParams(a, b, drivers)
    }

    return {
        formValuesEqual,

        withJSON(values, json, drivers) {
            const read = readJSON(json, drivers, values)

            return 'values' in read ? {...values, ...read.values, json} : {...values, json}
        },

        inView: (values, json, drivers) => (
            json
                ? {
                        ...values,
                        params: withoutEmptyOverrides(values.params),
                        json: JSON.stringify(toJSON(values, drivers), null, 4)
                    }
                : {...values, json: null}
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
            const unchanged = !!saved && saved.driver === values.driver && saved.profileId === values.profileId &&
                sameParams(values, saved, drivers)
            const {profileId} = values
            const missing = profileId !== null && !availableProfiles(values, drivers).some(({id}) => id === profileId)
            const profile = missing ? F.profile.missing : null
            const displayName = validateAttr({type: 'string', max: MAX_DISPLAY_NAME}, values.displayName)
            const read = values.json === null ? null : readJSON(values.json, drivers, values)
            if (read && 'problems' in read) {
                return {driver, profile, params, problems: read.problems, valid: false}
            }
            const problems = [
                ...own,
                ...fieldProblems({}, null, displayName ? {message: displayName} : null, 'display_name'),
                ...fieldProblems({}, null, driver ? {message: driver} : null, 'driver'),
                ...fieldProblems({}, null, profile ? {message: profile} : null, 'profile_id'),
                ...fieldProblems(def, values.params, params, 'params')
            ]

            return {
                driver,
                profile,
                params,
                problems,
                valid: !own.length && !displayName && !driver && ((!profile && !params) || unchanged)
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
