import type {PeripheralDriver} from '@/api/endpoints'
import type {Peripheral, SlaveDevice} from '@/api/types'
import {fieldErrors, validateAttr} from '@/attrdefs/build'
import {nestedFromUI, nestedToUI, newUIValue, parseJSON} from '@/attrdefs/nested'
import type {Problem} from '@/attrdefs/problems'
import {fieldProblems, shapeProblem} from '@/attrdefs/problems'
import type {Attrdef, FieldErrors} from '@/attrdefs/types'
import {collator} from '@/ports/devices'
import type {DeviceStatus} from '@/ports/devices'
import {strings} from '@/strings'
import {deepEqual} from '@/utils/deep-equal'
import {formatText} from '@/utils/format'

/** Two parts, so that it can't be the address of a peripheral. */
export const ADD_PATH = '/peripherals/add/new'

const F = strings.peripherals.form

/** What the server accepts as a name. */
const NAME_RE = /^[a-zA-Z_][a-zA-Z0-9_.-]{0,63}$/

export const MAX_DISPLAY_NAME = 64

export type PeripheralStatus = Extract<DeviceStatus, 'online' | 'offline' | 'disabled'>

/** As in the old UI: an enabled peripheral is online unless it says otherwise. */
export function peripheralStatus(peripheral: Peripheral): PeripheralStatus {
    if (!peripheral.enabled) {
        return 'disabled'
    }

    return peripheral.online === false ? 'offline' : 'online'
}

export function peripheralLabel(peripheral: Pick<Peripheral, 'id' | 'display_name'>): string {
    return peripheral.display_name || peripheral.id
}

/** The peripheral of each port that has one, by port id. */
export function peripheralsByPort(peripherals: Peripheral[]): Map<string, Peripheral> {
    const byPort = new Map<string, Peripheral>()
    for (const peripheral of peripherals) {
        for (const portId of peripheral.ports) {
            byPort.set(portId, peripheral)
        }
    }

    return byPort
}

export interface PeripheralRow {
    id: string
    label: string
    driver: string
    driverName: string
    status: PeripheralStatus
    portCount: number
}

export type PeripheralSortKey = 'status' | 'label' | 'driver' | 'ports'

const STATUS_ORDER: PeripheralStatus[] = ['online', 'offline', 'disabled']

function compareByKey(a: PeripheralRow, b: PeripheralRow, key: PeripheralSortKey): number {
    switch (key) {
        case 'status':
            return STATUS_ORDER.indexOf(a.status) - STATUS_ORDER.indexOf(b.status)
        case 'driver':
            return collator.compare(a.driverName, b.driverName)
        case 'ports':
            return a.portCount - b.portCount
        default:
            return collator.compare(a.label, b.label)
    }
}

/** Rows sorted by `key`; ties go naturally by label, then id. */
export function peripheralRows(
    peripherals: Peripheral[], key: PeripheralSortKey = 'label', descending = false
): PeripheralRow[] {
    const sign = descending ? -1 : 1

    return peripherals
        .map(p => ({
            id: p.id, label: peripheralLabel(p), driver: p.driver, driverName: p.driver_display_name,
            status: peripheralStatus(p), portCount: p.ports.length
        }))
        .sort((a, b) =>
            sign * compareByKey(a, b, key) || collator.compare(a.label, b.label) || collator.compare(a.id, b.id)
        )
}

/** The text a search is matched against, so a search can span several fields. */
export function rowSearchText(row: PeripheralRow): string {
    return [row.label, row.id, row.driverName, row.driver].filter(Boolean).join(' ')
}

export type ForceEnabledChoice = 'disabled' | 'auto' | 'enabled'

export function toChoice(forceEnabled: boolean | null | undefined): ForceEnabledChoice {
    return forceEnabled === true ? 'enabled' : forceEnabled === false ? 'disabled' : 'auto'
}

export function fromChoice(choice: ForceEnabledChoice): boolean | null {
    return choice === 'enabled' ? true : choice === 'disabled' ? false : null
}

/** A param as its field holds it, with the definition that the field had. */
interface KeptParam {
    def: Attrdef
    value: unknown
}

/** The fields of the add and edit forms, all as the user types them. */
export interface PeripheralFormValues {
    name: string
    displayName: string
    /** The path of the driver. */
    driver: string
    /** The driver is given by its path, rather than picked from the list. */
    custom: boolean
    /** What the fields of the params hold, or a JSON text when the driver has no definitions for them. */
    params: unknown
    /** The params of drivers picked before that this one doesn't take, in case that another one does. */
    kept: Record<string, KeptParam>
    forceEnabled: ForceEnabledChoice
    /** The text of the JSON view, or null in the form view. While it has errors, the rest is as it was before them. */
    json: string | null
    /** The peripheral is not on the server yet, so it has no saved secrets. */
    isNew: boolean
}

/** What the server shows instead of a sensitive param; sending it back keeps the saved value. */
const HIDDEN = 'set'

/** The definition of params that the UI knows nothing about, which are edited as one JSON text. */
const UNKNOWN_PARAMS: Attrdef = {}

export function findDriver(drivers: PeripheralDriver[], path: string): PeripheralDriver | undefined {
    return drivers.find(({driver}) => driver === path)
}

/** The definition of the params, as an object, or one without a type for a driver that has none. */
export function paramsDef(
    {driver, custom}: Pick<PeripheralFormValues, 'driver' | 'custom'>, drivers: PeripheralDriver[]
): Attrdef {
    return (!custom && findDriver(drivers, driver)?.params) || UNKNOWN_PARAMS
}

export function emptyFormValues(): PeripheralFormValues {
    return {
        name: '', displayName: '', driver: '', custom: false, params: '', kept: {}, forceEnabled: 'auto', json: null,
        isNew: true
    }
}

export function formValuesFrom(peripheral: Peripheral, drivers: PeripheralDriver[]): PeripheralFormValues {
    const {driver} = peripheral
    const custom = !findDriver(drivers, driver)

    return {
        name: peripheral.name ?? '',
        displayName: peripheral.display_name || '',
        driver,
        custom,
        params: nestedToUI(paramsDef({driver, custom}, drivers), peripheral.params ?? {}),
        kept: {},
        forceEnabled: toChoice(peripheral.force_enabled),
        json: null,
        isNew: false
    }
}

/** The names of saved params that the driver doesn't take, such as after an upgrade. */
export function unknownParams(peripheral: Peripheral, drivers: PeripheralDriver[]): string[] {
    const {properties} = findDriver(drivers, peripheral.driver)?.params ?? {}

    return properties ? Object.keys(peripheral.params ?? {}).filter(name => !Object.hasOwn(properties, name)) : []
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
function keepParams({params, kept}: PeripheralFormValues, def: Attrdef): Record<string, KeptParam> {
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
): Pick<PeripheralFormValues, 'kept'> & {params: Record<string, unknown>} {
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
export function withDriver(
    values: PeripheralFormValues, driver: string, custom: boolean, drivers: PeripheralDriver[]
): PeripheralFormValues {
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

function sameParams(a: PeripheralFormValues, b: PeripheralFormValues, drivers: PeripheralDriver[]): boolean {
    const [paramsA, paramsB] = [a, b].map(values => paramsFrom(paramsDef(values, drivers), values.params))

    return paramsA && paramsB ? deepEqual(paramsA, paramsB) : a.params === b.params
}

export function formValuesEqual(
    a: PeripheralFormValues, b: PeripheralFormValues, drivers: PeripheralDriver[]
): boolean {
    if (a.json !== null && 'problems' in readJSON(a.json, drivers, a.isNew)) {
        return deepEqual(parseJSON(a.json), toJSON(b, drivers))
    }

    return a.name === b.name && a.displayName === b.displayName && a.driver === b.driver && a.custom === b.custom &&
        a.forceEnabled === b.forceEnabled && sameParams(a, b, drivers)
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

/** All the values as one object, as the JSON view shows them. */
function toJSON(values: PeripheralFormValues, drivers: PeripheralDriver[]): Record<string, unknown> {
    return {
        name: values.name || null,
        display_name: values.displayName,
        driver: values.driver.trim(),
        params: paramsFrom(paramsDef(values, drivers), values.params) ?? {},
        force_enabled: fromChoice(values.forceEnabled)
    }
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

/** The values that the text of the JSON view stands for, or what keeps the form from showing them. */
function readJSON(
    text: string, drivers: PeripheralDriver[], isNew: boolean
): {values: Omit<PeripheralFormValues, 'kept' | 'json' | 'isNew'>} | {problems: Problem[]} {
    const json = parseJSON(text) as Record<string, unknown> | undefined
    if (json === undefined) {
        return {problems: [syntaxProblem(text)]}
    }
    const driver = typeof json?.driver === 'string' ? json.driver : ''
    const custom = !!driver && !findDriver(drivers, driver)
    const def = paramsDef({driver, custom}, drivers)
    const problem = shapeProblem({type: 'object', properties: {
        name: {type: 'string', nullable: true}, display_name: {type: 'string'}, driver: {type: 'string'},
        params: def.type ? def : {type: 'object', values: {}}, force_enabled: {type: 'boolean', nullable: true}
    }}, json, '', isNew ? HIDDEN : undefined)
    if (problem) {
        return {problems: [problem]}
    }

    return {values: {
        name: json.name as string | null ?? '',
        displayName: json.display_name as string | undefined ?? '',
        driver,
        custom,
        params: nestedToUI(def, json.params ?? {}, HIDDEN),
        forceEnabled: toChoice(json.force_enabled as boolean | null | undefined)
    }}
}

/** The values after the text of the JSON view changes. The fields follow it for as long as they can show it. */
export function withJSON(
    values: PeripheralFormValues, json: string, drivers: PeripheralDriver[]
): PeripheralFormValues {
    const read = readJSON(json, drivers, values.isNew)

    return 'values' in read ? {...values, ...read.values, json} : {...values, json}
}

/** The same values in the JSON view or in the form view. */
export function inView(
    values: PeripheralFormValues, json: boolean, drivers: PeripheralDriver[]
): PeripheralFormValues {
    return {...values, json: json ? JSON.stringify(toJSON(values, drivers), null, 4) : null}
}

/** Whether another view can't show the values as they are, since their JSON has errors. */
export function hasBrokenJSON(values: PeripheralFormValues, drivers: PeripheralDriver[]): boolean {
    return values.json === null
        ? paramsFrom(paramsDef(values, drivers), values.params) === undefined
        : 'problems' in readJSON(values.json, drivers, values.isNew)
}

/** An error text, or null for an empty or valid name. A slave's name can't start it, as ports are named after it. */
export function validateName(name: string, slaves: Record<string, SlaveDevice>): string | null {
    if (!name) {
        return null
    }
    if (!NAME_RE.test(name)) {
        return F.nameInvalid
    }

    const prefix = name.split('.', 1)[0] ?? name

    return slaves[prefix] ? formatText(F.nameReserved, {device: prefix}) : null
}

/** The first error of the form's fields, shown beside them, or null when it can be sent. */
export interface PeripheralFormErrors {
    name: string | null
    driver: string | null
    params: FieldErrors | null
    /** All of the above one by one, and those of a JSON text that the fields can't show. */
    problems: Problem[]
    valid: boolean
}

/**
 * What is wrong with the fields. Params that are the same as in `saved` don't stop the others from being applied, since
 * the server doesn't check them again.
 */
export function formErrors(
    values: PeripheralFormValues, slaves: Record<string, SlaveDevice>, drivers: PeripheralDriver[],
    saved?: PeripheralFormValues
): PeripheralFormErrors {
    const def = paramsDef(values, drivers)
    const name = validateName(values.name, slaves)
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
    const read = values.json === null ? null : readJSON(values.json, drivers, values.isNew)
    if (read && 'problems' in read) {
        return {name, driver, params, problems: read.problems, valid: false}
    }
    const problems = [
        ...fieldProblems({}, null, name ? {message: name} : null, 'name'),
        ...fieldProblems({}, null, displayName ? {message: displayName} : null, 'display_name'),
        ...fieldProblems({}, null, driver ? {message: driver} : null, 'driver'),
        ...fieldProblems(def, values.params, params, 'params')
    ]
    const unchanged = !!saved && saved.driver === values.driver && sameParams(values, saved, drivers)

    return {name, driver, params, problems, valid: !name && !displayName && !driver && (!params || unchanged)}
}

/** The body for adding a peripheral, with values that passed `formErrors()`. */
export function addBody(values: PeripheralFormValues, drivers: PeripheralDriver[]): Record<string, unknown> {
    return toJSON(values, drivers)
}

/** The body for changing a peripheral. Params that stay the same are left out, as the form may not show all of them. */
export function patchBody(
    values: PeripheralFormValues, saved: PeripheralFormValues, drivers: PeripheralDriver[]
): Record<string, unknown> {
    const {params, ...body} = addBody(values, drivers)

    return values.driver === saved.driver && sameParams(values, saved, drivers) ? body : {...body, params}
}
