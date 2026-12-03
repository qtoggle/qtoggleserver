import {strings} from '@/strings'

export type Tone = 'primary' | 'warning' | 'error'
export type DotTone = 'info' | 'success' | 'warning' | 'error'
/** How a read-only status attribute is drawn. */
export type MeterKind = 'usage' | 'battery' | 'temperature' | 'wifi'

/** Usage above this is orange, and above the second one red. For the battery it is the other way round. */
export const USAGE_WARNING = 75
export const USAGE_ERROR = 90
export const BATTERY_WARNING = 25
export const BATTERY_ERROR = 10
/** Device temperatures in °C: cool below 45, normal below 60, then orange, then red from 75. */
export const TEMP_COOL = 45
export const TEMP_WARNING = 60
export const TEMP_ERROR = 75

export const clampPercent = (value: number): number => Math.min(100, Math.max(0, value))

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

    return Math.min(3, Math.max(0, Math.round(value)))
}

/** The word for a Wi-Fi level, with the dBm when the device gives one. */
export function wifiText(value: number): string {
    const word = strings.attrdefs.device.wifiSignal.levels[wifiLevel(value)]!

    return value < 0 ? `${word} (${value} dBm)` : word
}

/** The temperature, rounded to one decimal. */
export const temperatureText = (celsius: number): string => String(Math.round(celsius * 10) / 10)
