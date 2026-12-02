// Slice, total, label and color rules of the pie chart widget, kept apart from its template so they can be tested.
import type {Port} from '@/api/types'
import {strings} from '@/strings'

import {cfgBoolean, cfgNumber, cfgString} from './config'

type Config = Record<string, unknown> | undefined
type PortLookup = (id: string) => Port | null

export const MAX_PORTS = 20
/** The donut's hole, as a share of its radius; as the old UI's 66% cutout. */
export const CUTOUT = 0.66
/** Short of a full turn, since an arc cannot start and end on the same point. */
const MAX_SWEEP = 0.99999

export interface PieConfig {
    max: number
    unit: string
    multiplier: number
    decimals: number
    showTotal: boolean
    showLegend: boolean
    portIds: string[]
    labels: string[]
    colors: string[]
}

export interface Slice {
    label: string
    value: number
    /** The stored color name; empty when unset. */
    color: string
    /** The "Remaining" slice, drawn faded. */
    faded: boolean
}

export interface Arc {
    slice: Slice
    path: string
}

function stringList(value: unknown): string[] {
    return Array.isArray(value) ? value.map(v => typeof v === 'string' ? v : '') : []
}

export function pieChartConfig(config: Config): PieConfig {
    return {
        max: cfgNumber(config, 'max', 100),
        unit: cfgString(config, 'unit'),
        multiplier: cfgNumber(config, 'multiplier', 1),
        decimals: Math.max(0, Math.min(10, Math.round(cfgNumber(config, 'decimals', 0)))),
        showTotal: cfgBoolean(config, 'showTotal', true),
        showLegend: cfgBoolean(config, 'showLegend', true),
        portIds: stringList(config?.portIds).slice(0, MAX_PORTS),
        labels: stringList(config?.labels),
        colors: stringList(config?.colors)
    }
}

/** Valid when there is at least one port and every one exists, is enabled, online and numeric. */
export function pieChartValid(config: PieConfig, port: PortLookup): boolean {
    return config.portIds.length > 0 && config.portIds.every((id) => {
        const p = port(id)
        return !!p && p.enabled && p.online !== false && p.type === 'number'
    })
}

/** Whether the chart shows a single port with no value, which dims it. */
export function pieChartDisabled(config: PieConfig, port: PortLookup): boolean {
    return config.portIds.length === 1 && typeof port(config.portIds[0]!)?.value !== 'number'
}

/** The stored label, else the port's display name or id. */
export function sliceLabel(config: PieConfig, index: number, port: Port | null): string {
    return config.labels[index] || port?.display_name || config.portIds[index] || ''
}

function roundTo(value: number, decimals: number): number {
    return Number(value.toFixed(decimals))
}

/**
 * One slice per port, or for a single port its value against `max` plus a faded remainder. The old UI had no
 * default color, so an empty color stays empty and `resolveColor` picks its fallback.
 */
export function pieSlices(config: PieConfig, port: PortLookup): Slice[] {
    const value = (id: string): number => {
        const v = port(id)?.value
        return typeof v === 'number' ? v : 0
    }
    const slice = (index: number, amount: number): Slice => ({
        label: sliceLabel(config, index, port(config.portIds[index]!)),
        value: roundTo(amount, config.decimals),
        color: config.colors[index] ?? '',
        faded: false
    })

    if (config.portIds.length !== 1) {
        return config.portIds.map((id, i) => slice(i, value(id) * config.multiplier))
    }

    const amount = value(config.portIds[0]!) * config.multiplier
    const main = slice(0, Math.min(config.max, Math.max(0, amount)))

    return [main, {
        label: strings.dashboard.remaining,
        value: roundTo(config.max - main.value, config.decimals),
        color: main.color,
        faded: true
    }]
}

/** The text in the middle of the donut: the total with the unit, or null when hidden. */
export function pieTotalText(config: PieConfig, slices: Slice[]): string | null {
    if (!config.showTotal) {
        return null
    }
    const total = config.portIds.length > 1 ? slices.reduce((sum, s) => sum + s.value, 0) : slices[0]?.value ?? 0

    return total.toFixed(config.decimals) + config.unit
}

function point(radius: number, fraction: number): string {
    const angle = fraction * 2 * Math.PI
    return `${(radius * Math.sin(angle)).toFixed(3)} ${(-radius * Math.cos(angle)).toFixed(3)}`
}

/** A ring segment around (0, 0) from `start` to `end`, as turn fractions from the top, clockwise. */
export function arcPath(start: number, end: number, outer: number, inner: number): string {
    const sweep = Math.min(end - start, MAX_SWEEP)
    const stop = start + sweep
    const large = sweep > 0.5 ? 1 : 0

    return `M ${point(outer, start)} A ${outer} ${outer} 0 ${large} 1 ${point(outer, stop)} ` +
        `L ${point(inner, stop)} A ${inner} ${inner} 0 ${large} 0 ${point(inner, start)} Z`
}

/** One ring segment per slice with a positive value, sized by its share of all values. */
export function pieArcs(slices: Slice[], outer: number, inner: number): Arc[] {
    const total = slices.reduce((sum, s) => sum + Math.max(0, s.value), 0)
    if (total <= 0) {
        return []
    }

    const arcs: Arc[] = []
    let start = 0
    for (const slice of slices) {
        if (slice.value <= 0) {
            continue
        }
        const end = start + slice.value / total
        arcs.push({slice, path: arcPath(start, end, outer, inner)})
        start = end
    }

    return arcs
}
