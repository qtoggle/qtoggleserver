import {useVirtualizer} from '@tanstack/vue-virtual'
import {useResizeObserver} from '@vueuse/core'
import {computed, ref, toValue, watch, type ComponentPublicInstance, type MaybeRefOrGetter, type Ref} from 'vue'

import {SCROLL_CLASS} from '@/router/scroll'

/** Shorter lists render every row, which is cheap enough and keeps them simple. */
export const VIRTUAL_MIN_ROWS = 100
const OVERSCAN = 8

function scroller(): HTMLElement | null {
    return document.querySelector(`.${SCROLL_CLASS}`)
}

export interface VirtualRow<T> {
    item: T
    index: number
}

/**
 * Render only the rows of a long list that are in view of the page's scroller, plus a few around them. Put spacers of
 * `before` and `after` pixels around the rows, and pass each row element to `measure`.
 */
export function useVirtualList<T>(
    items: Ref<T[]>, list: Ref<HTMLElement | null>, rowHeight: number, gap: MaybeRefOrGetter<number> = 0
) {
    const enabled = computed(() => items.value.length > VIRTUAL_MIN_ROWS)
    // Where the list starts in the scroller's content.
    const scrollMargin = ref(0)
    function updateMargin(): void {
        const element = scroller()
        if (element && list.value) {
            scrollMargin.value = list.value.getBoundingClientRect().top - element.getBoundingClientRect().top +
                element.scrollTop
        }
    }
    // The list element changes when the layout switches between a table and cards.
    watch(list, updateMargin, {flush: 'post', immediate: true})
    useResizeObserver(() => scroller()?.firstElementChild as HTMLElement | undefined, updateMargin)

    const virtualizer = useVirtualizer(computed(() => ({
        count: enabled.value ? items.value.length : 0,
        getScrollElement: scroller,
        estimateSize: () => rowHeight,
        overscan: OVERSCAN,
        scrollMargin: scrollMargin.value,
        gap: toValue(gap)
    })))

    const virtualRows = computed(() => enabled.value ? virtualizer.value.getVirtualItems() : [])
    const rows = computed<VirtualRow<T>[]>(() => enabled.value
        ? virtualRows.value.map(row => ({item: items.value[row.index]!, index: row.index}))
        : items.value.map((item, index) => ({item, index})))
    const before = computed(() => {
        const first = virtualRows.value[0]
        return first ? first.start - scrollMargin.value : 0
    })
    const after = computed(() => {
        const last = virtualRows.value[virtualRows.value.length - 1]
        return last ? virtualizer.value.getTotalSize() - (last.end - scrollMargin.value) : 0
    })

    function measure(element: Element | ComponentPublicInstance | null): void {
        const node = element && '$el' in element ? element.$el as Element : element
        if (enabled.value && node) {
            virtualizer.value.measureElement(node)
        }
    }

    return {rows, before, after, measure}
}
