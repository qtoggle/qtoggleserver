import type {PortValue} from './types'

const ROUND_FACTOR = 1e6

/** Numbers rounded to 6 decimals, as in the old UI, so float noise from sliders and steps isn't written. */
export function roundPortValue<T extends PortValue>(value: T): T {
    return (typeof value === 'number' ? Math.round(value * ROUND_FACTOR) / ROUND_FACTOR : value) as T
}
