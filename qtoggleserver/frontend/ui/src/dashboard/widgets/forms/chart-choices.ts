// The time choices of the history charts, with the stored shapes of the old UI.
import {strings} from '@/strings'

export interface Choice<T> {
    value: T
    label: string
}

function span(count: number, unit: string): string {
    const [one = unit, other = unit] = strings.widgets.chart.spans[unit] ?? []
    return `${count} ${count === 1 ? one : other}`
}

const INTERVALS: [number, string, number][] = [
    [1, 'second', 1], [5, 'second', 5], [10, 'second', 10], [30, 'second', 30],
    [1, 'minute', 60], [5, 'minute', 300], [10, 'minute', 600], [15, 'minute', 900], [30, 'minute', 1800],
    [1, 'hour', 3600], [4, 'hour', 14400], [8, 'hour', 28800], [12, 'hour', 43200],
    [1, 'day', 86400], [1, 'week', 86400 * 7], [1, 'month', 86400 * 31], [1, 'year', 86400 * 366]
]

/** Line chart windows; the value is the stored `timeInterval` in seconds. */
export function intervalChoices(): Choice<number>[] {
    return INTERVALS.map(([count, unit, seconds]) => ({value: seconds, label: span(count, unit)}))
}

export interface TimeGroups {
    multiplier: number
    unit: string
}

/** Group count, group unit, then the span they cover. */
const GROUPS: [number, string, number, string][] = [
    [60, 'second', 1, 'minute'], [5, 'minute', 5, 'minute'], [10, 'minute', 10, 'minute'],
    [15, 'minute', 15, 'minute'], [30, 'minute', 30, 'minute'], [60, 'minute', 1, 'hour'], [4, 'hour', 4, 'hour'],
    [8, 'hour', 8, 'hour'], [12, 'hour', 12, 'hour'], [24, 'hour', 1, 'day'], [7, 'weekDay', 1, 'week'],
    [31, 'day', 1, 'month'], [12, 'month', 1, 'year']
]

export function groupsKey(groups: TimeGroups): string {
    return `${groups.multiplier}:${groups.unit}`
}

/** Bar chart ranges; the value is the key of the stored `timeGroups`, as `{multiplier, unit}`. */
export function groupsChoices(): Choice<string>[] {
    return GROUPS.map(([multiplier, unit, count, spanUnit]) => ({
        value: groupsKey({multiplier, unit}),
        label: `${span(count, spanUnit)} (${strings.widgets.chart.every[unit]})`
    }))
}

export function groupsFromKey(key: string): TimeGroups | null {
    const [multiplier, unit] = key.split(':')
    return unit && Number.isFinite(Number(multiplier)) ? {multiplier: Number(multiplier), unit} : null
}
