import {ref} from 'vue'

import {pageSlot} from '@/utils/page-slot'

/** Whether the page is scrolled down from its top. AppLayout keeps it up to date. */
export const pageScrolled = ref(false)

const extendedSlot = pageSlot<true>()

/** Whether the current page has sticky rows under the top bar. The lowest one then draws the scroll shadow. */
export function topBarExtended(): boolean {
    return extendedSlot.current() !== null
}

/** Mark the calling component as a sticky row under the top bar, while `on` is true. */
export function useTopBarExtension(on: () => boolean): void {
    extendedSlot.use(() => on() ? true : null)
}
