// Panel geometry, ported from the old UI so panels look the same size.

/** Panel size when a panel doesn't store one. */
export const DEFAULT_PANEL_WIDTH = 5
export const DEFAULT_PANEL_HEIGHT = 5

/** Fractions of a cell. */
export const CELL_SPACING = 0.05
export const CELL_PADDING = 0.05
export const LABEL_HEIGHT = 0.2
export const LABEL_FONT_SIZE = 0.13

export interface CellSizeInput {
    /** Room for the panel, in pixels. */
    width: number
    height: number
    columns: number
    rows: number
    smallScreen: boolean
}

/** The cell size in pixels, rounded down to a multiple of 5, by the old UI's rules. */
export function computeCellSize({width, height, columns, rows, smallScreen}: CellSizeInput): number {
    const byWidth = width / columns
    const byHeight = height / rows

    let cell: number
    if (smallScreen || byWidth < byHeight) {
        cell = byWidth
    }
    else {
        // Fit the height, but never make the panel narrower than half the room.
        cell = Math.max(byHeight, width / 2 / columns)
    }

    if (!smallScreen) {
        cell = Math.min(cell, Math.max(width, height) / 10)
    }

    return Math.max(0, Math.floor(cell / 5) * 5)
}
