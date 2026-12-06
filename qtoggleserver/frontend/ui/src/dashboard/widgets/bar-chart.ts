// Config, time group and bar value rules of the bar chart widget.
import type {HistorySample} from '@/api/endpoints'

import {cfgBoolean, cfgNumber, cfgString} from './config'

type Config = Record<string, unknown> | undefined

export type GroupUnit = 'second' | 'minute' | 'hour' | 'day' | 'weekDay' | 'month'
export type BarInfo = 'difference' | 'maximum' | 'minimum' | 'average' | 'changes' | 'on-time' | 'off-time'

const UNITS: GroupUnit[] = ['second', 'minute', 'hour', 'day', 'weekDay', 'month']
export const NUMBER_INFOS: BarInfo[] = ['difference', 'maximum', 'minimum', 'average']
export const BOOLEAN_INFOS: BarInfo[] = ['changes', 'on-time', 'off-time']

export interface BarChartConfig {
    portId: string
    color: unknown
    groups: {multiplier: number, unit: GroupUnit}
    min: number | null
    max: number | null
    unit: string
    multiplier: number
    decimals: number
    inverted: boolean
    /** What each bar shows; when unset or not for this port type, average for numbers and on time for booleans. */
    info: BarInfo
}

export function barChartConfig(config: Config, boolean: boolean): BarChartConfig {
    const groups = config?.timeGroups as {multiplier?: unknown, unit?: unknown} | undefined
    const unit = UNITS.find(u => u === groups?.unit) ?? 'hour'
    const multiplier = typeof groups?.multiplier === 'number' && groups.multiplier > 0 ? groups.multiplier : 24
    const infos = boolean ? BOOLEAN_INFOS : NUMBER_INFOS
    const optional = (key: string): number | null => typeof config?.[key] === 'number' ? config[key] as number : null

    return {
        portId: cfgString(config, 'portId'),
        color: config?.color,
        groups: {multiplier: Math.round(multiplier), unit},
        min: optional('min'),
        max: optional('max'),
        unit: cfgString(config, 'unit'),
        multiplier: cfgNumber(config, 'multiplier', 1),
        decimals: Math.max(0, Math.round(cfgNumber(config, 'decimals', 1))),
        inverted: cfgBoolean(config, 'inverted', false),
        info: infos.find(i => i === config?.barInfo) ?? infos[boolean ? 1 : 3]!
    }
}

/** Fetches values at the group edges instead of every sample, as the old UI did. */
export function usesEdgeValues(info: BarInfo): boolean {
    return info === 'difference'
}

function startOf(date: Date, unit: GroupUnit): void {
    switch (unit) {
        case 'month':
            date.setDate(1)
        // falls through
        case 'day':
        case 'weekDay':
            date.setHours(0)
        // falls through
        case 'hour':
            date.setMinutes(0)
        // falls through
        case 'minute':
            date.setSeconds(0)
        // falls through
        case 'second':
            date.setMilliseconds(0)
    }
}

const STEPS: Record<GroupUnit, (date: Date, count: number) => number> = {
    second: (d, n) => d.setSeconds(d.getSeconds() + n),
    minute: (d, n) => d.setMinutes(d.getMinutes() + n),
    hour: (d, n) => d.setHours(d.getHours() + n),
    day: (d, n) => d.setDate(d.getDate() + n),
    weekDay: (d, n) => d.setDate(d.getDate() + n),
    month: (d, n) => d.setMonth(d.getMonth() + n)
}

function step(date: Date, unit: GroupUnit, count: number): void {
    STEPS[unit](date, count)
}

/** The edges of the groups in local time, oldest first; the last one is the end of the current group. */
export function groupEdges(groups: BarChartConfig['groups'], now: number): number[] {
    const date = new Date(now)
    startOf(date, groups.unit)
    step(date, groups.unit, 1)
    const edges = [date.getTime()]
    for (let i = 0; i < groups.multiplier; i++) {
        step(date, groups.unit, -1)
        edges.unshift(date.getTime())
    }

    return edges
}

/** A bar's label: the second, minute, hour, day of month, weekday or month it covers, as in the old UI. */
export function groupLabel(timestamp: number, unit: GroupUnit, locale?: string): string {
    const date = new Date(timestamp)
    const pad = (n: number): string => String(n).padStart(2, '0')
    switch (unit) {
        case 'second': return pad(date.getSeconds())
        case 'minute': return `${pad(date.getHours())}:${pad(date.getMinutes())}`
        case 'hour': return `${pad(date.getHours())}:00`
        case 'day': return pad(date.getDate())
        case 'weekDay': return date.toLocaleDateString(locale, {weekday: 'short'})
        case 'month': return date.toLocaleDateString(locale, {month: 'short'})
    }
}

/** On or off time in milliseconds; the value before the first sample counts as the opposite of it. */
function stateTime(samples: HistorySample[], on: boolean, from: number, to: number): number {
    let duration = Boolean(samples[0]!.value) === on ? 0 : samples[0]!.timestamp - from
    let start: number | null = null
    let last: unknown = null
    for (const {value, timestamp} of samples) {
        // The old UI never updated `last`, so a repeated value restarted the count and lost time.
        if (value === last) {
            continue
        }
        last = value
        if (Boolean(value) === on) {
            start = timestamp
        }
        else if (start != null) {
            duration += timestamp - start
            start = null
        }
    }

    return start == null ? duration : duration + to - start
}

/** One bar's value from its samples, which lie between `from` and `to`. */
export function barValue(info: BarInfo, samples: HistorySample[], from: number, to: number): number {
    if (!samples.length) {
        return 0
    }
    const values = samples.map(s => Number(s.value))
    switch (info) {
        case 'difference': return values.at(-1)! - values[0]!
        case 'maximum': return Math.max(...values)
        case 'minimum': return Math.min(...values)
        case 'average': return values.reduce((a, b) => a + b, 0) / values.length
        case 'changes': return values.slice(1).filter((v, i) => v !== values[i]).length
        case 'on-time': return stateTime(samples, true, from, to)
        case 'off-time': return stateTime(samples, false, from, to)
    }
}

/**
 * The bar values, scaled and rounded. `samples` are all samples since the first edge, or with edge values, the
 * value at each edge (the last one being the current value). The current bar ends at `now`; the old UI counted on
 * and off time up to the group's end, in the future.
 */
export function barValues(
    config: BarChartConfig, edges: number[], samples: (HistorySample | null)[], now: number
): number[] {
    const prepared = samples.map(s => s && config.inverted && typeof s.value === 'boolean'
        ? {...s, value: !s.value}
        : s)
    const scale = (v: number): number => Number((v * config.multiplier).toFixed(config.decimals))

    return edges.slice(0, -1).map((from, i) => {
        const to = edges[i + 1]!
        let group: HistorySample[]
        if (usesEdgeValues(config.info)) {
            const a = prepared[i]
            const b = prepared[i + 1]
            group = a && b ? [a, b] : []
        }
        else {
            group = prepared.filter((s): s is HistorySample => !!s && s.timestamp >= from && s.timestamp < to)
        }

        return scale(barValue(config.info, group, from, Math.min(to, now)))
    })
}
