import type {Port} from '@/api/types'

export function replaceAt<T>(rows: T[], index: number, patch: Partial<T>): T[] {
    return rows.map((row, i) => i === index ? {...row, ...patch} : row)
}

/** Keeps at least `min` rows. */
export function removeAt<T>(rows: T[], index: number, min = 0): T[] {
    return rows.length > min ? rows.filter((_, i) => i !== index) : rows
}

/** Keeps at most `max` rows. */
export function appendRow<T>(rows: T[], row: T, max = Infinity): T[] {
    return rows.length < max ? [...rows, row] : rows
}

/** `count` values spread evenly from `min` to `max`. */
export function spreadValues(min: number, max: number, count: number): number[] {
    return Array.from({length: count}, (_, i) => count > 1 ? min + i * (max - min) / (count - 1) : min)
}

/** The bounds a value input takes from a port. */
export function valueBounds(port: Port | undefined): {min?: number, max?: number, step?: number} {
    return {min: port?.min, max: port?.max, step: port?.step ?? (port?.integer ? 1 : undefined)}
}

/** Colors for new rows in a list, so they start out different. */
const PALETTE = ['@cyan-color', '@orange-color', '@green-color', '@red-color', '@magenta-color', '@blue-color',
    '@yellow-color']

export function paletteColor(index: number): string {
    return PALETTE[index % PALETTE.length]!
}
