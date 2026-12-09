// Chart widgets size their axes from a label font of a fraction of a cell, as in the old UI, so the plot gets the room.
import uPlot from 'uplot'

import {chartAxis} from '@/dashboard/chart-colors'

const DAY = 86400

const formats = {
    second: uPlot.fmtDate('{HH}:{mm}:{ss}'),
    minute: uPlot.fmtDate('{HH}:{mm}'),
    day: uPlot.fmtDate('{MMM} {D}'),
    month: uPlot.fmtDate('{MMM} {YYYY}')
}

/** One-line time labels, as the old UI's: `14:00`, with the date at midnight, then `Dec 9` and `Dec 2026`. */
export function timeLabel(seconds: number, step: number): string {
    const date = new Date(seconds * 1000)
    if (step < 60) {
        return formats.second(date)
    }
    if (step < DAY) {
        const midnight = date.getHours() === 0 && date.getMinutes() === 0
        return midnight ? formats.day(date) : formats.minute(date)
    }
    return step < 28 * DAY ? formats.day(date) : formats.month(date)
}

let measure: CanvasRenderingContext2D | null = null

function textWidth(font: string, texts: string[]): number {
    measure ??= document.createElement('canvas').getContext('2d')
    if (!measure) {
        return 0
    }
    measure.font = font
    return Math.max(0, ...texts.map(text => measure!.measureText(text).width))
}

export interface WidgetChartLayout {
    padding: uPlot.Padding
    x: uPlot.Axis
    y: uPlot.Axis
}

/** Compact axes and padding for a chart widget whose labels use `fontSize` pixels. */
export function widgetChartLayout(fontSize: number, time: boolean): WidgetChartLayout {
    const {stroke, grid, ticks, font} = chartAxis(fontSize)
    const tick = Math.max(1, Math.round(fontSize * 0.3))
    const base = {stroke, grid, font, ticks: {...ticks, size: tick}, gap: tick}
    return {
        // Room above for half the top y label, and on the right for half the last x label.
        padding: [Math.ceil(fontSize * 0.6), Math.ceil(fontSize * 1.5), 0, 0],
        x: {
            ...base,
            size: Math.ceil(fontSize * 1.2) + 2 * tick,
            space: fontSize * 4,
            values: time ? (_u, splits, _i, _space, step) => splits.map(s => timeLabel(s, step)) : undefined
        },
        y: {
            ...base,
            space: fontSize * 2,
            size: (_u, values) => Math.ceil(textWidth(base.font, values ?? [])) + 3 * tick
        }
    }
}
