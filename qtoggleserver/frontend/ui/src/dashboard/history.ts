import {inBackground} from '@/api/client'
import type {HistorySample} from '@/api/endpoints'
import {getPortHistory} from '@/api/endpoints'
import {strings} from '@/strings'

/** The API's maximum per request. */
export const HISTORY_PAGE_SIZE = 10000
/** At most 50k samples per chart, as in the old UI. */
export const MAX_HISTORY_REQUESTS = 5
/** Charts show at most this many points, as in the old UI. */
export const MAX_CHART_POINTS = 1000

export class TooMuchHistoryError extends Error {

    constructor() {
        super(strings.dashboard.tooMuchHistory)
    }

}

/**
 * All samples between `from` and `to`, fetched in pages. Throws `TooMuchHistoryError` past the request limit.
 * Its callers show their own loading state, so the requests are background ones.
 */
export async function fetchHistory(portId: string, from: number, to: number): Promise<HistorySample[]> {
    const samples: HistorySample[] = []
    let start = from
    for (let request = 0; request < MAX_HISTORY_REQUESTS; request++) {
        const page = await inBackground(() => getPortHistory(portId, start, to, HISTORY_PAGE_SIZE))
        samples.push(...page)
        if (page.length < HISTORY_PAGE_SIZE) {
            return samples
        }
        start = page.at(-1)!.timestamp + 1
    }

    throw new TooMuchHistoryError()
}

export interface Point {
    x: number
    y: number
}

/**
 * Cut points down to about `max`, keeping each window's lowest and highest point in time order, so peaks survive.
 * Ported from the old UI.
 */
export function decimate(points: Point[], max = MAX_CHART_POINTS): Point[] {
    if (points.length <= max) {
        return points
    }

    const windowSize = Math.ceil(points.length * 2 / max)
    const result: Point[] = []
    for (let start = 0; start < points.length; start += windowSize) {
        const window = points.slice(start, start + windowSize)
        let low = window[0]!
        let high = window[0]!
        for (const point of window) {
            if (point.y < low.y) {
                low = point
            }
            if (point.y > high.y) {
                high = point
            }
        }
        for (const point of low.x <= high.x ? [low, high] : [high, low]) {
            if (result.at(-1)?.x !== point.x) {
                result.push(point)
            }
        }
    }

    return result
}

/** Smooth with a centered moving average over `length` points, as the old UI's chart smoothing. */
export function movingAverage(points: Point[], length: number): Point[] {
    const half = Math.floor(length / 2)
    return points.map((point, i) => {
        const window = points.slice(Math.max(0, i - half), Math.min(points.length, i - half + length))
        return {x: point.x, y: window.reduce((sum, p) => sum + p.y, 0) / window.length}
    })
}
