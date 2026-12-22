import {PASSWORD_MASK} from '@/attrdefs/nested'
import {strings} from '@/strings'

const t = strings.attrdefs.wifi

/** The attributes that hold the Wi-Fi settings. An empty network name turns Wi-Fi off, as the API says. */
export const WIFI_ATTRS = ['wifi_ssid', 'wifi_key', 'wifi_bssid']
/** The attributes that report the connection. */
export const CURRENT_WIFI_ATTRS = ['wifi_bssid_current', 'wifi_signal_strength']

export const BSSID_PATTERN = /^[a-fA-F0-9]{2}(:[a-fA-F0-9]{2}){5}$/

/** The Wi-Fi settings as the form edits them. Fields that `on` turns off keep their text, but aren't sent. */
export interface WifiValue {
    on: boolean
    ssid: string
    /** A mask while the key that is set stays the same. */
    key: string
    anyAp: boolean
    bssid: string
}

/** The connection now: the access point in use (empty when not connected) and the signal from 0 to 3, or null. */
export interface WifiCurrent {
    bssid: string | null
    strength: number | null
}

export type WifiErrors = Partial<Record<'ssid' | 'bssid', string>>

const text = (value: unknown): string => typeof value === 'string' ? value : ''

export function wifiFromAttrs(attrs: Record<string, unknown>): WifiValue {
    const ssid = text(attrs.wifi_ssid)
    const bssid = text(attrs.wifi_bssid)

    return {on: !!ssid, ssid, key: attrs.wifi_key ? PASSWORD_MASK : '', anyAp: !bssid, bssid}
}

export function currentWifi(attrs: Record<string, unknown>): WifiCurrent {
    const {wifi_bssid_current: bssid, wifi_signal_strength: strength} = attrs

    return {bssid: typeof bssid === 'string' ? bssid : null, strength: typeof strength === 'number' ? strength : null}
}

/** Connected only with an access point in use; a strength of -1 also means no connection. */
export function isConnected(current: WifiCurrent): boolean {
    return !!current.bssid && current.strength !== -1
}

/** The key is left out while it stays the same, and the device keeps the one it has. */
export function wifiToAttrs(value: WifiValue): Record<string, unknown> {
    if (!value.on) {
        return {wifi_ssid: '', wifi_key: '', wifi_bssid: ''}
    }

    return {
        wifi_ssid: value.ssid,
        ...(value.key !== PASSWORD_MASK && {wifi_key: value.key}),
        wifi_bssid: value.anyAp ? '' : value.bssid
    }
}

/** Any access point or a specific one. A specific one starts from the one in use, so it is easy to keep. */
export function withAnyAp(value: WifiValue, any: boolean, current: WifiCurrent): WifiValue {
    if (any) {
        return {...value, anyAp: true, bssid: ''}
    }

    return {...value, anyAp: false, bssid: value.bssid || current.bssid || ''}
}

/** What is wrong with each setting that is sent; empty when all is well. */
export function wifiErrors(value: WifiValue): WifiErrors {
    const errors: WifiErrors = {}
    if (!value.on) {
        return errors
    }
    // The inputs cap the lengths, so only missing and malformed values are left to check.
    if (!value.ssid) {
        errors.ssid = strings.attrdefs.validation.required
    }
    if (!value.anyAp) {
        errors.bssid = !value.bssid
            ? strings.attrdefs.validation.required
            : BSSID_PATTERN.test(value.bssid) ? undefined : t.invalidBssid
    }

    return Object.fromEntries(Object.entries(errors).filter(([, error]) => error)) as WifiErrors
}
