// The proportions shared by the round widgets: OnOffButton, PushButton, IncDecButtons, RadioButtons and the sliders.
// Colors and shadows are the `.round-*` classes in main.css.
import {useElementSize} from '@vueuse/core'
import {computed, inject, type InjectionKey, type Ref} from 'vue'

import {CELL_PADDING} from '@/dashboard/layout'

/** The gap between a handle and its track's edge, as a fraction of a cell. */
export const BEZEL = 0.025

/** The bezel in whole pixels, as in the old UI. A fraction would round differently on each side. */
export function bezelPx(cell: number): number {
    return Math.max(1, Math.round(BEZEL * cell))
}

/** The bezel and the cell padding as CSS lengths, for elements whose `em` is one cell. */
export const BEZEL_CSS = `max(1px, round(${BEZEL}em, 1px))`
export const PADDING_EM = `${CELL_PADDING}em`

/** The panel's cell size in pixels, which is its grid's font size, for widgets to share. */
export const CELL_SIZE_KEY: InjectionKey<Ref<number>> = Symbol('cell-size')

/** The content box size in pixels, and the cell size, which is the grid's font size. */
export function useCellSize(content: Ref<HTMLElement | null>) {
    const {width, height} = useElementSize(content)
    // Reading the computed font size of every widget forces a style recalculation each, which is slow on panels.
    const provided = inject(CELL_SIZE_KEY, null)
    const cell = provided ?? computed(() => {
        // The font size isn't reactive; reading the size makes this recompute when the panel resizes.
        void width.value
        void height.value
        return content.value ? parseFloat(getComputedStyle(content.value).fontSize) : 0
    })
    return {width, height, cell}
}
