// Rearranges a panel's widgets into fewer columns, for screens too narrow for its own layout.
import type {Rect} from './edit'

export interface ReflowItem extends Rect {
    id: string
    /** Fixed-size widgets can't be made narrower. */
    fixed: boolean
}

export interface Reflowed {
    rects: Map<string, Rect>
    columns: number
    rows: number
}

/** How many columns to reflow into at `width` pixels; `columns` when the panel's own layout still fits. */
export function reflowColumns(width: number, columns: number, items: ReflowItem[], minCell: number): number {
    if (width / columns >= minCell) {
        return columns
    }
    const widestFixed = Math.max(1, ...items.filter(i => i.fixed).map(i => i.width))
    return Math.min(columns, Math.max(Math.floor(width / minCell), widestFixed))
}

function bounds(items: ReflowItem[]): Rect {
    const left = Math.min(...items.map(i => i.left))
    const top = Math.min(...items.map(i => i.top))
    return {
        left, top,
        width: Math.max(...items.map(i => i.left + i.width)) - left,
        height: Math.max(...items.map(i => i.top + i.height)) - top
    }
}

/** Splits `items` along the lines no widget crosses: rows for 'top', columns for 'left'. */
function cut(items: ReflowItem[], start: 'top' | 'left'): ReflowItem[][] {
    const size = start === 'top' ? 'height' : 'width'
    const sorted = [...items].sort((a, b) => a[start] - b[start])
    const parts: ReflowItem[][] = []
    let end = -Infinity
    for (const item of sorted) {
        if (item[start] >= end) {
            parts.push([])
        }
        parts.at(-1)!.push(item)
        end = Math.max(end, item[start] + item[size])
    }
    return parts
}

/** Breaks `items` into pieces no wider than `columns`, keeping neighbors together where it can. */
function split(items: ReflowItem[], columns: number): ReflowItem[][] {
    if (bounds(items).width <= columns) {
        return [items]
    }
    const bands = cut(items, 'top')
    if (bands.length > 1) {
        return bands.flatMap(band => split(band, columns))
    }
    const chunks = cut(items, 'left')
    if (chunks.length === 1) {
        return items.map(item => [item])
    }
    // Side by side chunks stay together as long as they fit.
    const pieces: ReflowItem[][] = []
    for (const chunk of chunks) {
        const last = pieces.at(-1)
        if (last && bounds([...last, ...chunk]).width <= columns) {
            last.push(...chunk)
        }
        else {
            pieces.push(chunk)
        }
    }
    return pieces.flatMap(piece => split(piece, columns))
}

/**
 * Lays `items` out in `columns`, piece by piece in reading order. Each piece keeps its own arrangement. The result
 * uses only as many columns as the pieces need.
 */
export function reflow(items: ReflowItem[], columns: number): Reflowed {
    const used: boolean[][] = []
    const free = (r: Rect): boolean => {
        for (let y = r.top; y < r.top + r.height; y++) {
            for (let x = r.left; x < r.left + r.width; x++) {
                if (used[y]?.[x]) {
                    return false
                }
            }
        }
        return true
    }

    const rects = new Map<string, Rect>()
    let fromRow = 0
    let width = 1
    let height = 0
    for (const piece of items.length ? split(items, columns) : []) {
        const box = bounds(piece)
        // A single widget wider than the room is made narrower.
        const size = {width: Math.min(box.width, columns), height: box.height}
        let found: Rect | undefined
        for (let top = fromRow; !found; top++) {
            for (let left = 0; left + size.width <= columns && !found; left++) {
                if (free({left, top, ...size})) {
                    found = {left, top, ...size}
                }
            }
        }
        const spot = found!
        for (const item of piece) {
            rects.set(item.id, {
                left: spot.left + item.left - box.left,
                top: spot.top + item.top - box.top,
                width: Math.min(item.width, size.width),
                height: item.height
            })
        }
        for (let y = spot.top; y < spot.top + size.height; y++) {
            const row = used[y] ??= []
            for (let x = spot.left; x < spot.left + size.width; x++) {
                row[x] = true
            }
        }
        fromRow = spot.top
        width = Math.max(width, spot.left + size.width)
        height = Math.max(height, spot.top + size.height)
    }
    return {rects, columns: width, rows: Math.max(height, 1)}
}
