// The value model shared by Slider, ProgressBar and MultiValueSlider, ported from the old `analog-widget.js`.
import type {Port} from '@/api/types'
import {DEFAULT_COLOR, resolveColor} from '@/dashboard/colors'

import {cfgBoolean, cfgNumber, cfgString} from './config'

export type Snap = 'none' | 'loose' | 'strict'

export interface Tick {
    value: number
    label: string
    color?: string
    /** Position along the track, 0 to 1. */
    factor: number
}

export interface AnalogConfig {
    portId: string
    min: number
    max: number
    minColor: string
    maxColor: string
    negativeProgress: boolean
    displayValue: boolean
    displayUnit: boolean
    unit: string
    decimals: number
    snap: Snap
    displayTicks: boolean
    displayTicksUnits: boolean
    colorTicks: boolean
    ticksStep: number
    ticksCount: number
    customTicks: {value: number, label: string, color?: string}[]
}

/**
 * Read a stored config with the old defaults. `ticksOnly` (MultiValueSlider) takes min and max from the custom
 * ticks and always snaps to them, as before.
 */
export function analogConfig(config: Record<string, unknown> | undefined, ticksOnly = false): AnalogConfig {
    const customTicks = Array.isArray(config?.customTicks)
        ? (config.customTicks as AnalogConfig['customTicks']).filter(t => typeof t?.value === 'number')
        : []
    const snap = cfgString(config, 'snap', 'none')
    const result: AnalogConfig = {
        portId: cfgString(config, 'portId'),
        min: cfgNumber(config, 'min', 0),
        max: cfgNumber(config, 'max', 100),
        minColor: cfgString(config, 'minColor', '@gray-color'),
        maxColor: cfgString(config, 'maxColor', DEFAULT_COLOR),
        negativeProgress: cfgBoolean(config, 'negativeProgress'),
        displayValue: cfgBoolean(config, 'displayValue', true),
        displayUnit: cfgBoolean(config, 'displayUnit', true),
        unit: cfgString(config, 'unit'),
        decimals: cfgNumber(config, 'decimals', 0),
        snap: snap === 'loose' || snap === 'strict' ? snap : 'none',
        displayTicks: cfgBoolean(config, 'displayTicks'),
        displayTicksUnits: cfgBoolean(config, 'displayTicksUnits'),
        colorTicks: cfgBoolean(config, 'colorTicks'),
        ticksStep: Math.max(1, cfgNumber(config, 'ticksStep', 1)),
        ticksCount: cfgNumber(config, 'ticksCount', 0),
        customTicks
    }

    if (ticksOnly && customTicks.length) {
        result.min = Math.min(...customTicks.map(t => t.value))
        result.max = Math.max(...customTicks.map(t => t.value))
        result.snap = 'strict'
    }

    return result
}

export function valueToFactor(config: AnalogConfig, value: number): number {
    return config.max === config.min ? 0 : (value - config.min) / (config.max - config.min)
}

export function factorToValue(config: AnalogConfig, factor: number): number {
    return config.min + factor * (config.max - config.min)
}

/** Keep a value within min and max, whichever is larger. */
export function clampValue(config: AnalogConfig, value: number): number {
    const low = Math.min(config.min, config.max)
    const high = Math.max(config.min, config.max)
    return Math.min(Math.max(value, low), high)
}

/** The ticks: the custom ones, or `ticksCount` evenly spread from min to max. MultiValueSlider spaces them evenly. */
export function analogTicks(config: AnalogConfig, ticksOnly = false): Tick[] {
    let ticks: Omit<Tick, 'factor'>[]
    if (config.customTicks.length) {
        ticks = config.customTicks
    }
    else {
        ticks = []
        const count = config.ticksCount
        for (let i = 0; i < count; i++) {
            const value = i < count - 1 ? config.min + i * (config.max - config.min) / (count - 1) : config.max
            const label = value.toFixed(config.decimals) + (config.displayTicksUnits ? config.unit : '')
            ticks.push({value, label})
        }
    }

    return ticks.map((tick, i) => ({
        ...tick,
        factor: ticksOnly ? (ticks.length > 1 ? i / (ticks.length - 1) : 0) : valueToFactor(config, tick.value)
    }))
}

/** The color at a value, mixed between the min and max colors in CSS, so theme variables still work. */
export function colorAt(config: AnalogConfig, value: number): string {
    const percent = Math.round(Math.min(1, Math.max(0, valueToFactor(config, value))) * 100)
    return `color-mix(in srgb, ${resolveColor(config.maxColor)} ${percent}%, ${resolveColor(config.minColor)})`
}

export interface Snapped {
    factor: number
    /** Where to draw the handle while dragging: loose snapping only pulls it in near a tick. */
    dragFactor: number
    tick: Tick | null
}

/** Snap a track position to the ticks. `looseDistance` is in factor units. */
export function snapFactor(ticks: Tick[], snap: Snap, factor: number, looseDistance: number): Snapped {
    if (!ticks.length || snap === 'none') {
        return {factor, dragFactor: factor, tick: null}
    }

    let best = ticks[0]!
    for (const tick of ticks) {
        if (Math.abs(tick.factor - factor) < Math.abs(best.factor - factor)) {
            best = tick
        }
    }

    if (Math.abs(best.factor - factor) < looseDistance) {
        return {factor: best.factor, dragFactor: best.factor, tick: best}
    }
    if (snap === 'strict') {
        return {factor: best.factor, dragFactor: factor, tick: best}
    }

    return {factor, dragFactor: factor, tick: null}
}

/** The value text: a custom tick's label when the value sits on one, else the number with its unit. */
export function analogText(config: AnalogConfig, value: number, tick: Tick | null): string {
    if (tick && config.customTicks.length) {
        return tick.label
    }

    return value.toFixed(config.decimals) + (config.displayUnit ? config.unit : '')
}

/** Round before writing: to an integer for integer ports, else to the shown decimals, as before. */
export function roundForWrite(config: AnalogConfig, port: Port | null, value: number): number {
    if (port?.integer) {
        return Math.round(value)
    }

    const scale = 10 ** config.decimals
    return Math.round(value * scale) / scale
}
