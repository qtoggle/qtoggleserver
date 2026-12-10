// Panel geometry. Cells and spacing are as in the old UI; how a panel fits the screen is new.

/** Panel size when a panel doesn't store one, as in the old UI. */
export const DEFAULT_PANEL_WIDTH = 5
export const DEFAULT_PANEL_HEIGHT = 5

/** Size of a new panel. */
export const NEW_PANEL_WIDTH = 15
export const NEW_PANEL_HEIGHT = 15

/** Fractions of a cell. */
export const CELL_SPACING = 0.05
export const CELL_PADDING = 0.05
export const LABEL_HEIGHT = 0.2
export const LABEL_FONT_SIZE = 0.13

/** How a panel fits the screen: by width, by height, whole, or by width with its widgets rearranged. */
export type PanelFit = 'width' | 'height' | 'both' | 'reflow'
export type ScreenShape = 'landscape' | 'portrait'
export const PANEL_FITS: PanelFit[] = ['width', 'height', 'both', 'reflow']
export const DEFAULT_FIT: Record<ScreenShape, PanelFit> = {landscape: 'both', portrait: 'reflow'}

/** Reflow rearranges the widgets when cells would be smaller than this, in pixels. */
export const REFLOW_MIN_CELL = 64

/** The panel's fit on screens of `shape`, from its `fit` field, else the default. */
export function panelFit(panel: {fit?: {landscape?: string, portrait?: string}}, shape: ScreenShape): PanelFit {
    const fit = panel.fit?.[shape] as PanelFit | undefined
    return fit && PANEL_FITS.includes(fit) ? fit : DEFAULT_FIT[shape]
}

export interface CellSizeInput {
    /** Room for the panel, in pixels. */
    width: number
    height: number
    columns: number
    rows: number
    fit: PanelFit
}

/** The cell size in whole pixels. Reflow fits the width, as its columns already suit the room. */
export function computeCellSize({width, height, columns, rows, fit}: CellSizeInput): number {
    const byWidth = width / columns
    const byHeight = height / rows
    const cell = fit === 'height' ? byHeight : fit === 'both' ? Math.min(byWidth, byHeight) : byWidth
    return Math.max(0, Math.floor(cell))
}
