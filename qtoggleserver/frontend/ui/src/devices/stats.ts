import {strings} from '@/strings'

const d = strings.attrdefs.device

export type Tone = 'primary' | 'warning' | 'error'
export type DotTone = 'info' | 'success' | 'warning' | 'error'
export type StatKind = 'cpu' | 'mem' | 'storage' | 'battery' | 'temperature' | 'wifi'

export interface StatTile {
    kind: StatKind
    /** The device attribute the tile shows. */
    attr: string
    label: string
    icon: string
    /** The figure, or a word for the Wi-Fi level. */
    text: string
    unit?: string
    /** Fill of the meter bar, 0 to 100. Only for percentages. */
    percent?: number
    tone: Tone
    /** Temperature only: the colour of the dot beside the value. */
    dot?: DotTone
    /** Wi-Fi only: how many of the 4 bars are filled. */
    bars?: number
    /** Wi-Fi only: the signal in dBm, when the device gives one. */
    dbm?: number
}

/** The attributes shown as tiles instead of form fields. */
export const STAT_ATTRS = [
    'cpu_usage', 'mem_usage', 'storage_usage', 'battery_level', 'temperature', 'wifi_signal_strength'
]

/** Usage above this is orange, and above the second one red. For the battery it is the other way round. */
export const USAGE_WARNING = 75
export const USAGE_ERROR = 90
export const BATTERY_WARNING = 25
export const BATTERY_ERROR = 10
/** Device temperatures in °C: cool below 45, normal below 60, then orange, then red from 75. */
export const TEMP_COOL = 45
export const TEMP_WARNING = 60
export const TEMP_ERROR = 75

export const isStatAttr = (name: string): boolean => STAT_ATTRS.includes(name)

const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value))

export function usageTone(percent: number): Tone {
    if (percent > USAGE_ERROR) {
        return 'error'
    }

    return percent > USAGE_WARNING ? 'warning' : 'primary'
}

export function batteryTone(percent: number): Tone {
    if (percent < BATTERY_ERROR) {
        return 'error'
    }

    return percent < BATTERY_WARNING ? 'warning' : 'primary'
}

export function batteryIcon(percent: number): string {
    if (percent < BATTERY_ERROR) {
        return 'i-bi-battery'
    }

    return percent < 60 ? 'i-bi-battery-half' : 'i-bi-battery-full'
}

export function temperatureDot(celsius: number): DotTone {
    if (celsius >= TEMP_ERROR) {
        return 'error'
    }
    if (celsius >= TEMP_WARNING) {
        return 'warning'
    }

    return celsius < TEMP_COOL ? 'info' : 'success'
}

/** The signal as a level 0 to 3. Negative values are dBm, which some devices report instead of a level. */
export function wifiLevel(value: number): number {
    if (value < 0) {
        if (value >= -60) {
            return 3
        }
        if (value >= -70) {
            return 2
        }

        return value >= -80 ? 1 : 0
    }

    return clamp(Math.round(value), 0, 3)
}

const WIFI_ICONS = ['i-bi-wifi-1', 'i-bi-wifi-1', 'i-bi-wifi-2', 'i-bi-wifi']
const WIFI_TONES: Tone[] = ['error', 'warning', 'primary', 'primary']

function percentTile(kind: StatKind, attr: string, label: string, icon: string, value: number): StatTile {
    const percent = clamp(value, 0, 100)

    return {kind, attr, label, icon, text: String(Math.round(value)), unit: '%', percent, tone: usageTone(percent)}
}

function wifiTile(value: number): StatTile {
    const level = wifiLevel(value)
    const tile: StatTile = {
        kind: 'wifi',
        attr: 'wifi_signal_strength',
        label: d.wifiSignal.name,
        icon: WIFI_ICONS[level]!,
        text: d.wifiSignal.levels[level]!,
        tone: WIFI_TONES[level]!,
        bars: level + 1
    }
    if (value < 0) {
        tile.dbm = value
    }

    return tile
}

/** The tiles for the status attributes a device reports, in a fixed order. */
export function deviceStats(attrs: Record<string, unknown>): StatTile[] {
    const num = (name: string): number | null => {
        const value = attrs[name]

        return typeof value === 'number' && Number.isFinite(value) ? value : null
    }
    const tiles: StatTile[] = []
    const cpu = num('cpu_usage')
    const mem = num('mem_usage')
    const storage = num('storage_usage')
    const battery = num('battery_level')
    const temperature = num('temperature')
    const wifi = num('wifi_signal_strength')

    if (cpu != null) {
        tiles.push(percentTile('cpu', 'cpu_usage', d.cpuUsage.name, 'i-bi-cpu', cpu))
    }
    if (mem != null) {
        tiles.push(percentTile('mem', 'mem_usage', d.memUsage.name, 'i-bi-memory', mem))
    }
    if (storage != null) {
        tiles.push(percentTile('storage', 'storage_usage', d.storageUsage.name, 'i-bi-device-hdd', storage))
    }
    if (battery != null) {
        const percent = clamp(battery, 0, 100)
        tiles.push({
            kind: 'battery',
            attr: 'battery_level',
            label: d.batteryLevel.name,
            icon: batteryIcon(percent),
            text: String(Math.round(battery)),
            unit: '%',
            percent,
            tone: batteryTone(percent)
        })
    }
    if (temperature != null) {
        tiles.push({
            kind: 'temperature',
            attr: 'temperature',
            label: d.temperature.name,
            icon: 'i-bi-thermometer-half',
            text: String(Math.round(temperature * 10) / 10),
            unit: '°C',
            tone: 'primary',
            dot: temperatureDot(temperature)
        })
    }
    if (wifi != null) {
        tiles.push(wifiTile(wifi))
    }

    return tiles
}
