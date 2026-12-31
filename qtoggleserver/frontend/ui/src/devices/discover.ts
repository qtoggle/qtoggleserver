import type {DiscoveredDevice} from '@/api/endpoints'
import {collator} from '@/ports/devices'

/**
 * A slave's page is `/devices/<name>`, and a name could be any word, so the page has two segments, which no name
 * can fill. The old UI avoided a clash with `~` before names.
 */
export const DISCOVER_PATH = '/devices/add/discover'

/** Seconds the server scans for, as in the old UI. */
export const SCAN_TIMEOUT = 15

// The old UI's keys, so saved settings carry over.
export const TARGET_SSID_PREF = ['devices', 'target_wifi_ssid']
export const USE_IP_ADDRESSES_PREF = ['devices', 'use_ip_addresses']
export const USE_CUSTOM_PASSWORD_PREF = ['devices', 'use_custom_password']

/** COMPAT: the old UI saved these secrets in the prefs; they are not saved any more, and are removed when found. */
export const SECRET_PREFS = [['devices', 'target_wifi_key'], ['devices', 'custom_password']]

export const MAX_SSID_LENGTH = 32
export const MAX_KEY_LENGTH = 64
export const MAX_PASSWORD_LENGTH = 32

export interface DiscoveredRow {
    name: string
    /** The display name, or the name when there is none. */
    label: string
    device: DiscoveredDevice
}

function text(value: unknown): string {
    return value == null ? '' : String(value)
}

export function discoveredRow(device: DiscoveredDevice): DiscoveredRow {
    const name = text(device.attrs.name)

    return {name, label: text(device.attrs.display_name) || name, device}
}

/** Rows sorted by display name, as in the old UI. */
export function discoveredRows(devices: DiscoveredDevice[]): DiscoveredRow[] {
    return devices.map(discoveredRow).sort((a, b) => collator.compare(a.label, b.label))
}

export function rowSearchText(row: DiscoveredRow): string {
    return `${row.label} ${row.name}`
}

/** Scan progress from 0 to 100, which stays at 100 when the server takes longer than the timeout. */
export function scanProgress(elapsedMs: number): number {
    return Math.min(100, elapsedMs / (SCAN_TIMEOUT * 10))
}

export interface AdoptSettings {
    ssid: string
    key: string
    useIpAddresses: boolean
    useCustomPassword: boolean
    customPassword: string
}

export type AdoptError = 'ssid' | 'key' | 'customPassword' | 'adminPassword'

/**
 * What stops adopting, given the attributes of the hub. Without an admin password on the hub, the devices would get a
 * password nobody can set. The hub's own network needs its key, which the hub doesn't tell.
 */
export function adoptErrors(settings: AdoptSettings, hub: Record<string, unknown>): AdoptError[] {
    const errors: AdoptError[] = []
    if (!settings.ssid.trim()) {
        errors.push('ssid')
    }
    else if (!settings.key && hub.wifi_key && settings.ssid === hub.wifi_ssid) {
        errors.push('key')
    }
    if (settings.useCustomPassword && !settings.customPassword) {
        errors.push('customPassword')
    }
    if (!hub.admin_password && !settings.useCustomPassword) {
        errors.push('adminPassword')
    }

    return errors
}

/** The attributes to set on the discovered device. A custom password also goes to the other levels it has. */
export function adoptAttrs(settings: AdoptSettings, device: DiscoveredDevice): Record<string, unknown> {
    const attrs: Record<string, unknown> = {wifi_ssid: settings.ssid, wifi_key: settings.key}
    if (settings.useCustomPassword) {
        attrs.admin_password = settings.customPassword
        for (const level of ['normal_password', 'viewonly_password']) {
            if (level in device.attrs) {
                attrs[level] = settings.customPassword
            }
        }
    }

    return attrs
}

/** The request body for `POST /devices`, from the configured device. */
export function adoptedDeviceBody(configured: DiscoveredDevice, useIpAddresses: boolean): Record<string, unknown> {
    return {
        scheme: configured.scheme,
        host: useIpAddresses ? configured.ip_address : configured.hostname,
        port: configured.port,
        path: configured.path,
        admin_password: configured.admin_password
    }
}
