import type {SlaveDevice} from '@/api/types'
import {collator, slaveStatus} from '@/ports/devices'
import type {DeviceStatus} from '@/ports/devices'

// The same keys as the old UI saved, so a user's choices carry over.
export const SHOW_OFFLINE_PREF = ['devices', 'show_offline_devices']
export const SHOW_DISABLED_PREF = ['devices', 'show_disabled_devices']

/** Both kinds of devices show unless the pref says otherwise. */
export function showByPref(pref: unknown): boolean {
    return pref !== false
}

export interface DeviceRow {
    name: string
    /** The display name, or the name when there is none. */
    label: string
    address: string
    vendor: string
    firmware: string
    status: DeviceStatus
}

function text(value: unknown): string {
    return value == null ? '' : String(value)
}

export function deviceRow(slave: SlaveDevice): DeviceRow {
    const attrs = slave.attrs ?? {}

    return {
        name: slave.name,
        label: text(attrs.display_name) || slave.name,
        address: text(attrs.ip_address_current) || slave.host,
        vendor: text(attrs.vendor),
        firmware: text(attrs.version),
        status: slaveStatus(slave)
    }
}

/** Rows for the devices to show, sorted naturally by label. Disabled devices count as offline. */
export function deviceRows(slaves: SlaveDevice[], showOffline: boolean, showDisabled: boolean): DeviceRow[] {
    return slaves
        .filter(slave => showOffline || slave.online)
        .filter(slave => showDisabled || slave.enabled)
        .map(deviceRow)
        .sort((a, b) => collator.compare(a.label, b.label) || collator.compare(a.name, b.name))
}

/** The text a search is matched against, so a search can span several columns. */
export function rowSearchText(row: DeviceRow): string {
    return [row.label, row.name, row.address, row.vendor, row.firmware].filter(Boolean).join(' ')
}
