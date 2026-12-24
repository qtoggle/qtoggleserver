import type {PeripheralDriver} from '@/api/endpoints'
import type {Peripheral, SlaveDevice} from '@/api/types'
import {fieldErrors} from '@/attrdefs/build'
import {nestedFromUI, nestedToUI, newUIValue, parseJSON} from '@/attrdefs/nested'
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

/** The class name at the end of a driver path. */
export function shortDriver(driver: string): string {
    return driver.split('.').at(-1) ?? driver
}

export interface PeripheralRow {
    id: string
    label: string
    driver: string
    shortDriver: string
    status: PeripheralStatus
    static: boolean
}

/** Rows sorted naturally by label, then id. */
export function peripheralRows(peripherals: Peripheral[]): PeripheralRow[] {
    return peripherals
        .map(p => ({
            id: p.id, label: peripheralLabel(p), driver: p.driver, shortDriver: shortDriver(p.driver),
            status: peripheralStatus(p), static: p.static
        }))
        .sort((a, b) => collator.compare(a.label, b.label) || collator.compare(a.id, b.id))
}

/** The text a search is matched against, so a search can span several fields. */
export function rowSearchText(row: PeripheralRow): string {
    return [row.label, row.id, row.driver].filter(Boolean).join(' ')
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
    return {name: '', displayName: '', driver: '', custom: false, params: '', kept: {}, forceEnabled: 'auto'}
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
        forceEnabled: toChoice(peripheral.force_enabled)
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
        const old = kept[name]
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
    const unchanged = !!saved && saved.driver === values.driver && sameParams(values, saved, drivers)

    return {name, driver, params, valid: !name && !driver && (!params || unchanged)}
}

/** The body for adding a peripheral, with values that passed `formErrors()`. */
export function addBody(values: PeripheralFormValues, drivers: PeripheralDriver[]): Record<string, unknown> {
    return {
        driver: values.driver.trim(),
        name: values.name || null,
        display_name: values.displayName,
        force_enabled: fromChoice(values.forceEnabled),
        params: paramsFrom(paramsDef(values, drivers), values.params)
    }
}

/** The body for changing a peripheral. Params that stay the same are left out, as the form may not show all of them. */
export function patchBody(
    values: PeripheralFormValues, saved: PeripheralFormValues, drivers: PeripheralDriver[]
): Record<string, unknown> {
    const {params, ...body} = addBody(values, drivers)

    return values.driver === saved.driver && sameParams(values, saved, drivers) ? body : {...body, params}
}
