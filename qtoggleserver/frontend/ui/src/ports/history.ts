import type {Point} from '@/dashboard/history'
import {decimate, movingAverage} from '@/dashboard/history'

/** The time windows to choose from, in seconds, as in the old UI. */
export const TIME_WINDOWS = [60, 600, 3600, 86400, 604800, 2678400, 31622400, 315532800]
/** The window shown at first, in milliseconds. */
export const INITIAL_WINDOW = 86400 * 1000
/** The smoothing window is this share of the points. */
export const FILTER_LEN_RATIO = 0.05
/** History is fetched this much beyond each side of the shown range. */
export const MARGIN_RATIO = 0.1
/** Points are shown in "auto" mode only while at most this many are in view. */
export const AUTO_POINTS_MAX = 200
const MIN_SPAN = 1000

export interface TimeRange {
    from: number
    to: number
}

export interface HistoryOptions {
    smooth: boolean
    fillArea: boolean
    /** `null` is "auto". */
    showDataPoints: boolean | null
    min: number | null
    max: number | null
}

export type OptionName = keyof HistoryOptions

/** The largest window that fits in the span, or null for a span shorter than all of them. */
export function windowForSpan(spanMs: number): number | null {
    const seconds = (spanMs + 1) / 1000
    return [...TIME_WINDOWS].reverse().find(w => w <= seconds) ?? null
}

/** The range to fetch for the one to show. */
export function withMargin(range: TimeRange): TimeRange {
    const margin = (range.to - range.from) * MARGIN_RATIO
    return {from: Math.round(range.from - margin), to: Math.round(range.to + margin)}
}

/** The window ending where the range ends, `windowMs` long. */
export function resizeRange(range: TimeRange, windowMs: number): TimeRange {
    return {from: range.to - windowMs, to: range.to}
}

export function previousRange(range: TimeRange, windowMs: number): TimeRange {
    const to = range.to - windowMs
    return {from: to - windowMs, to}
}

/** The window after the range; it stops at `now`, as there is no history in the future. */
export function nextRange(range: TimeRange, windowMs: number, now: number): TimeRange {
    const from = range.from + windowMs
    return from + windowMs > now ? {from: now - windowMs, to: now} : {from, to: from + windowMs}
}

/** The range kept inside the past and at least a second long. */
export function clampRange(range: TimeRange, now: number): TimeRange {
    const span = Math.max(MIN_SPAN, range.to - range.from)
    return range.to > now ? {from: now - span, to: now} : {from: range.from, to: range.from + span}
}

/** Zoom by `factor` (above 1 zooms out) around the point at `anchor`, a 0 to 1 position in the range. */
export function zoomRange(range: TimeRange, factor: number, anchor: number, now: number): TimeRange {
    const span = range.to - range.from
    const next = Math.max(MIN_SPAN, span * factor)
    const from = range.from + (span - next) * anchor
    return clampRange({from, to: from + next}, now)
}

/** Move by `fraction` of the span, to the right for a positive one. */
export function panRange(range: TimeRange, fraction: number, now: number): TimeRange {
    const shift = (range.to - range.from) * fraction
    return clampRange({from: range.from + shift, to: range.to + shift}, now)
}

/** The path of an option in the prefs, shared with the old UI, which splits the port id at its dots. */
export function optionPath(portId: string, name: OptionName): string[] {
    return ['ports', ...portId.split('.'), 'history_chart', name]
}

export function optionsPath(portId: string): string[] {
    return ['ports', ...portId.split('.'), 'history_chart']
}

interface PortLimits {
    type: string
    min?: number
    max?: number
}

function numberOrNull(value: unknown): number | null {
    return typeof value === 'number' && Number.isFinite(value) ? value : null
}

/** Saved options over the defaults; a saved empty limit beats the port's own limit, as in the old UI. */
export function readOptions(saved: unknown, port: PortLimits): HistoryOptions {
    const boolean = port.type === 'boolean'
    const prefs = saved && typeof saved === 'object' ? saved as Record<string, unknown> : {}
    const points = prefs.showDataPoints
    return {
        smooth: typeof prefs.smooth === 'boolean' ? prefs.smooth : false,
        fillArea: typeof prefs.fillArea === 'boolean' ? prefs.fillArea : boolean,
        showDataPoints: typeof points === 'boolean' || points === null ? points : false,
        min: 'min' in prefs ? numberOrNull(prefs.min) : boolean ? null : numberOrNull(port.min),
        max: 'max' in prefs ? numberOrNull(prefs.max) : boolean ? null : numberOrNull(port.max)
    }
}

/** The points to plot: decimated, then smoothed with a moving average (numbers only). */
export function historyPoints(
    samples: {timestamp: number, value: unknown}[], options: HistoryOptions, boolean: boolean
): Point[] {
    const points = decimate(samples.map(s => ({x: s.timestamp, y: Number(s.value)})))
    if (boolean) {
        return points.map(p => ({x: p.x, y: p.y ? 1 : 0}))
    }

    const rounded = points.map(p => ({x: p.x, y: Math.round(p.y * 1e6) / 1e6}))
    const length = Math.round(rounded.length * FILTER_LEN_RATIO)
    return options.smooth && length >= 2 ? movingAverage(rounded, length) : rounded
}

/** Whether data points show: always, never, or in "auto" mode only while few are in view. */
export function showPoints(mode: boolean | null, visibleCount: number): boolean {
    return mode ?? visibleCount <= AUTO_POINTS_MAX
}
