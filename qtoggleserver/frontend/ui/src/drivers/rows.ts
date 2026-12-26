import {collator} from '@/ports/devices'

/** An unavailable one is only saved: the server could not create it. */
export type DriverStatus = 'online' | 'offline' | 'disabled' | 'unavailable'

/** What the lists of everything that a driver runs show about each item. */
export interface DriverRow {
    id: string
    label: string
    /** What else users know it by, if anything. */
    subLabel?: string
    /** The path of the driver. */
    driver: string
    driverName: string
    status: DriverStatus
}

export type DriverSortKey = 'status' | 'label' | 'driver'

const STATUS_ORDER: DriverStatus[] = ['online', 'offline', 'disabled', 'unavailable']

/** Sort rows by a column of all lists, or by one that `compare` knows; ties go naturally by label, then id. */
export function sortRows<R extends DriverRow, K extends string>(
    rows: R[], key: K | DriverSortKey, descending: boolean, compare: (a: R, b: R, key: K) => number
): R[] {
    const sign = descending ? -1 : 1
    function compareByKey(a: R, b: R): number {
        switch (key) {
            case 'status':
                return STATUS_ORDER.indexOf(a.status) - STATUS_ORDER.indexOf(b.status)
            case 'driver':
                return collator.compare(a.driverName, b.driverName)
            case 'label':
                return collator.compare(a.label, b.label)
            default:
                return compare(a, b, key as K)
        }
    }

    return [...rows].sort((a, b) => (
        sign * compareByKey(a, b) || collator.compare(a.label, b.label) || collator.compare(a.id, b.id)
    ))
}

/** The text a search is matched against, so a search can span several fields. */
export function rowSearchText(row: DriverRow): string {
    return [row.label, row.subLabel, row.driverName, row.driver].filter(Boolean).join(' ')
}
