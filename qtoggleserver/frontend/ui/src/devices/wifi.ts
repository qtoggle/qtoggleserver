import {strings} from '@/strings'
import {formatText} from '@/utils/format'

const t = strings.attrdefs.wifi

/** The attributes that hold the Wi-Fi settings. An empty network name turns Wi-Fi off, as the API says. */
export const WIFI_ATTRS = ['wifi_ssid', 'wifi_key', 'wifi_bssid']
/** The attributes that report the connection. */
export const CURRENT_WIFI_ATTRS = ['wifi_bssid_current', 'wifi_signal_strength']

const MAX_SSID = 32
const MAX_KEY = 64
const BSSID_PATTERN = /^[a-fA-F0-9]{2}(:[a-fA-F0-9]{2}){5}$/

/** The Wi-Fi settings as the form edits them. Fields that `on` turns off keep their text, but aren't sent. */
export interface WifiValue {
    on: boolean
    ssid: string
    key: string
    anyAp: boolean
    bssid: string
}

/** The connection now: the access point in use, empty when not connected, and the signal from 0 to 3. */
export interface WifiCurrent {
    bssid: string
    strength: number | null
}

export type WifiErrors = Partial<Record<'ssid' | 'key' | 'bssid', string>>

const text = (value: unknown): string => typeof value === 'string' ? value : ''

export function wifiFromAttrs(attrs: Record<string, unknown>): WifiValue {
    const ssid = text(attrs.wifi_ssid)
    const bssid = text(attrs.wifi_bssid)

    return {on: !!ssid, ssid, key: text(attrs.wifi_key), anyAp: !bssid, bssid}
}

export function currentWifi(attrs: Record<string, unknown>): WifiCurrent {
    const strength = attrs.wifi_signal_strength

    return {bssid: text(attrs.wifi_bssid_current), strength: typeof strength === 'number' ? strength : null}
}

/** Connected only with an access point in use; a strength of -1 also means no connection. */
export function isConnected(current: WifiCurrent): boolean {
    return !!current.bssid && current.strength !== -1
}

export function wifiToAttrs(value: WifiValue): Record<string, unknown> {
    if (!value.on) {
        return {wifi_ssid: '', wifi_key: '', wifi_bssid: ''}
    }

    return {wifi_ssid: value.ssid, wifi_key: value.key, wifi_bssid: value.anyAp ? '' : value.bssid}
}

/** Any access point or a specific one. A specific one starts from the one in use, so it is easy to keep. */
export function withAnyAp(value: WifiValue, any: boolean, current: WifiCurrent): WifiValue {
    return any ? {...value, anyAp: true, bssid: ''} : {...value, anyAp: false, bssid: value.bssid || current.bssid}
}

/** What is wrong with each setting that is sent; empty when all is well. */
export function wifiErrors(value: WifiValue): WifiErrors {
    const errors: WifiErrors = {}
    if (!value.on) {
        return errors
    }
    if (!value.ssid) {
        errors.ssid = strings.attrdefs.validation.required
    }
    else if (value.ssid.length > MAX_SSID) {
        errors.ssid = formatText(strings.attrdefs.validation.maxLength, {count: MAX_SSID})
    }
    if (value.key.length > MAX_KEY) {
        errors.key = formatText(strings.attrdefs.validation.maxLength, {count: MAX_KEY})
    }
    if (!value.anyAp) {
        errors.bssid = !value.bssid
            ? strings.attrdefs.validation.required
            : BSSID_PATTERN.test(value.bssid) ? undefined : t.invalidBssid
    }

    return Object.fromEntries(Object.entries(errors).filter(([, error]) => error)) as WifiErrors
}
