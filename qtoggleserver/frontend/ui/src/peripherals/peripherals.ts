import type {Peripheral, SlaveDevice} from '@/api/types'
import {collator} from '@/ports/devices'
import type {DeviceStatus} from '@/ports/devices'
import {strings} from '@/strings'
import {formatText} from '@/utils/format'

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

/** The fields of the add and edit forms, all as the user types them. */
export interface PeripheralFormValues {
    name: string
    displayName: string
    driver: string
    params: string
    forceEnabled: ForceEnabledChoice
}

export function emptyFormValues(): PeripheralFormValues {
    return {name: '', displayName: '', driver: '', params: '', forceEnabled: 'auto'}
}

export function formValuesFrom(peripheral: Peripheral): PeripheralFormValues {
    return {
        name: peripheral.name ?? '',
        displayName: peripheral.display_name || '',
        driver: peripheral.driver,
        params: JSON.stringify(peripheral.params ?? {}, null, 4),
        forceEnabled: toChoice(peripheral.force_enabled)
    }
}

export function formValuesEqual(a: PeripheralFormValues, b: PeripheralFormValues): boolean {
    return a.name === b.name && a.displayName === b.displayName && a.driver === b.driver &&
        a.forceEnabled === b.forceEnabled && paramsKey(a.params) === paramsKey(b.params)
}

/** Parameters compare by what they hold, so reformatting alone is no change. */
function paramsKey(text: string): string {
    const parsed = parseParams(text)

    return 'value' in parsed ? JSON.stringify(parsed.value) : text
}

export type ParamsResult = {value: Record<string, unknown>} | {error: string}

/** Empty text means no parameters. The server only accepts an object. */
export function parseParams(text: string): ParamsResult {
    if (!text.trim()) {
        return {value: {}}
    }
    let value: unknown
    try {
        value = JSON.parse(text)
    }
    catch {
        return {error: F.paramsInvalid}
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
export function formErrors(values: PeripheralFormValues, slaves: Record<string, SlaveDevice>): {
    name: string | null
    params: string | null
    valid: boolean
} {
    const parsed = parseParams(values.params)
    const params = 'error' in parsed ? parsed.error : null
    const name = validateName(values.name, slaves)

    return {name, params, valid: !name && !params && !!values.driver.trim()}
}

/** The body for adding a peripheral, with values that passed `formErrors()`. */
export function addBody(values: PeripheralFormValues): Record<string, unknown> {
    return {
        driver: values.driver.trim(),
        name: values.name || null,
        display_name: values.displayName,
        force_enabled: fromChoice(values.forceEnabled),
        params: (parseParams(values.params) as {value: Record<string, unknown>}).value
    }
}

/** The server rebuilds the peripheral from the whole body, so a change sends all fields, as the old UI did. */
export const patchBody = addBody
