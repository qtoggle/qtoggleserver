// The proportions shared by the round widgets: OnOffButton, PushButton, IncDecButtons, RadioButtons and the sliders.
// Colors and shadows are the `.round-*` classes in main.css.
import {useElementSize} from '@vueuse/core'
import {computed, type Ref} from 'vue'

import {CELL_PADDING} from '@/dashboard/layout'

/** The gap between a handle and its track's edge, as a fraction of a cell. */
export const BEZEL = 0.025

/** The same two sizes as CSS lengths; one `em` is one cell inside a widget. */
export const BEZEL_EM = `${BEZEL}em`
export const PADDING_EM = `${CELL_PADDING}em`

/** The content box size in pixels, and the cell size, which is the grid's font size. */
export function useCellSize(content: Ref<HTMLElement | null>) {
    const {width, height} = useElementSize(content)
    const cell = computed(() => {
        // The font size isn't reactive; reading the size makes this recompute when the panel resizes.
        void width.value
        void height.value
        return content.value ? parseFloat(getComputedStyle(content.value).fontSize) : 0
    })
    return {width, height, cell}
}
