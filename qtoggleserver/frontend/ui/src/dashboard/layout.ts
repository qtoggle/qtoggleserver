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
export const DEFAULT_FIT: Record<ScreenShape, PanelFit> = {landscape: 'width', portrait: 'width'}

/** The most padding a panel can ask for, in percent of the room on each side. */
export const MAX_PANEL_PADDING = 33

/** Reflow rearranges the widgets when cells would be smaller than this, in pixels. */
export const REFLOW_MIN_CELL = 64

/** The panel's fit on screens of `shape`, from its `fit` field, else the default. */
export function panelFit(panel: {fit?: {landscape?: string, portrait?: string}}, shape: ScreenShape): PanelFit {
    const fit = panel.fit?.[shape] as PanelFit | undefined
    return fit && PANEL_FITS.includes(fit) ? fit : DEFAULT_FIT[shape]
}

/** Paddings the slider pulls toward, in percent. */
export const PANEL_PADDING_SNAPS = [10, 15, 20, 25]

/** A padding moved next to a snap value lands on it. The snap value it moves off doesn't pull, so each step can
    still be reached. */
export function snapPadding(value: number, previous: number): number {
    return PANEL_PADDING_SNAPS.find(snap => snap !== previous && Math.abs(value - snap) <= 1) ?? value
}

/** The panel's padding in percent on each side on screens of `shape`, from its `padding` field, else none. */
export function panelPadding(panel: {padding?: {landscape?: unknown, portrait?: unknown}}, shape: ScreenShape): number {
    const padding = Number(panel.padding?.[shape])
    return Number.isFinite(padding) ? Math.min(Math.max(padding, 0), MAX_PANEL_PADDING) : 0
}

export interface CellSizeInput {
    /** Room for the panel, in pixels. */
    width: number
    height: number
    columns: number
    rows: number
    fit: PanelFit
    /** Percent of the room on each side, along the side the panel fits. */
    padding?: number
}

/** The cell size in whole pixels. Reflow fits the width, as its columns already suit the room. Fitting both, the
    padding goes on the side that limits the panel. */
export function computeCellSize({width, height, columns, rows, fit, padding = 0}: CellSizeInput): number {
    const keep = 1 - 2 * padding / 100
    const byWidth = width / columns
    const byHeight = height / rows
    const byHeightFirst = fit === 'height' || (fit === 'both' && byHeight < byWidth)
    const cell = (byHeightFirst ? byHeight : byWidth) * keep
    return Math.max(0, Math.floor(cell))
}
