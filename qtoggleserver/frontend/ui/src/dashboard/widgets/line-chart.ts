// Config and data rules of the line chart widget.
import type {HistorySample} from '@/api/endpoints'
import type {Point} from '@/dashboard/history'
import {decimate, movingAverage} from '@/dashboard/history'

import {cfgBoolean, cfgNumber, cfgString} from './config'

type Config = Record<string, unknown> | undefined

/** Smoothing window as a share of the samples shown, per `smoothLevel`, as in the old UI. */
const SMOOTH_RATIOS = [0, 0.025, 0.075, 0.2]
/** Used when no interval is stored; the old config form always stored one. */
const DEFAULT_INTERVAL = 86400

export interface LineChartConfig {
    portId: string
    color: unknown
    /** The time window shown, in milliseconds up to now. */
    interval: number
    min: number | null
    max: number | null
    unit: string
    multiplier: number
    decimals: number
    inverted: boolean
    smoothLevel: number
    fillArea: boolean
    showDataPoints: boolean
}

function optionalNumber(config: Config, key: string): number | null {
    const value = config?.[key]
    return typeof value === 'number' ? value : null
}

export function lineChartConfig(config: Config): LineChartConfig {
    return {
        portId: cfgString(config, 'portId'),
        color: config?.color,
        interval: cfgNumber(config, 'timeInterval', DEFAULT_INTERVAL) * 1000,
        min: optionalNumber(config, 'min'),
        max: optionalNumber(config, 'max'),
        unit: cfgString(config, 'unit'),
        multiplier: cfgNumber(config, 'multiplier', 1),
        decimals: Math.max(0, Math.round(cfgNumber(config, 'decimals', 1))),
        inverted: cfgBoolean(config, 'inverted', false),
        smoothLevel: Math.max(0, Math.min(3, Math.round(cfgNumber(config, 'smoothLevel', 0)))),
        fillArea: cfgBoolean(config, 'fillArea', false),
        showDataPoints: cfgBoolean(config, 'showDataPoints', false)
    }
}

/**
 * The points to plot: decimated, smoothed (numbers only), then scaled and rounded. Booleans plot as 1 for on,
 * flipped by `inverted`; the old UI had this backwards.
 */
export function lineChartPoints(samples: HistorySample[], config: LineChartConfig, boolean: boolean): Point[] {
    let points = decimate(samples.map(s => ({x: s.timestamp, y: Number(s.value)})))
    if (boolean) {
        return points.map(p => ({x: p.x, y: (p.y ? 1 : 0) ^ (config.inverted ? 1 : 0)}))
    }

    const window = Math.round(points.length * SMOOTH_RATIOS[config.smoothLevel]!)
    if (window >= 2) {
        points = movingAverage(points, window)
    }

    return points.map(p => ({x: p.x, y: Number((p.y * config.multiplier).toFixed(config.decimals))}))
}

/** Whether a live value should be added after `last`; the old UI skipped values faster than the port's history. */
export function acceptLiveSample(last: HistorySample | undefined, timestamp: number, historyInterval: number): boolean {
    return !last || historyInterval <= 0 || timestamp - last.timestamp >= historyInterval * 1000
}
