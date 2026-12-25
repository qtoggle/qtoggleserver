import type {Driver} from '@/api/endpoints'
import type {Peripheral, SlaveDevice} from '@/api/types'
import {driverFormLogic, driverValuesFrom, emptyDriverValues} from '@/drivers/form'
import type {DriverFormErrors, DriverFormValues} from '@/drivers/form'
import {collator} from '@/ports/devices'
import type {DeviceStatus} from '@/ports/devices'
import {strings} from '@/strings'
import {formatText} from '@/utils/format'

/** Two parts, so that it can't be the address of a peripheral. */
export const ADD_PATH = '/peripherals/add/new'

export function peripheralPath(id: string): string {
    return `/peripherals/${encodeURIComponent(id)}`
}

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

/** The fields of the add and edit forms, all as the user types them. */
export interface PeripheralFormValues extends DriverFormValues {
    name: string
    forceEnabled: ForceEnabledChoice
}

export function emptyFormValues(): PeripheralFormValues {
    return {...emptyDriverValues(), name: '', forceEnabled: 'auto'}
}

export function formValuesFrom(peripheral: Peripheral, drivers: Driver[]): PeripheralFormValues {
    return {
        ...driverValuesFrom(peripheral, drivers),
        name: peripheral.name ?? '',
        forceEnabled: toChoice(peripheral.force_enabled)
    }
}

export const peripheralForm = driverFormLogic<PeripheralFormValues>({
    defs: {name: {type: 'string', nullable: true}, force_enabled: {type: 'boolean', nullable: true}},
    toJSON: ({name, forceEnabled}, common) => (
        {name: name || null, ...common, force_enabled: fromChoice(forceEnabled)}
    ),
    fromJSON: json => ({
        name: json.name as string | null ?? '',
        forceEnabled: toChoice(json.force_enabled as boolean | null | undefined)
    })
})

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
export interface PeripheralFormErrors extends DriverFormErrors {
    name: string | null
}

export function formErrors(
    values: PeripheralFormValues, slaves: Record<string, SlaveDevice>, drivers: Driver[], saved?: PeripheralFormValues
): PeripheralFormErrors {
    const name = validateName(values.name, slaves)

    return {name, ...peripheralForm.driverErrors(values, drivers, name ? [{path: 'name', message: name}] : [], saved)}
}
