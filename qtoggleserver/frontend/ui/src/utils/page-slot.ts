import {onBeforeUnmount, shallowRef, watchEffect} from 'vue'

export interface PageSlot<T> {
    /** The value the current page set, if any. */
    current: () => T | null
    /** Set the value while the calling component lives. Null leaves the slot empty. */
    use: (value: () => T | null) => void
}

/**
 * Something the current page shows in the app's frame, such as its crumbs. The newest page wins, so a page that fades
 * out doesn't clear the next one's.
 */
export function pageSlot<T>(): PageSlot<T> {
    const slot = shallowRef<{owner: symbol, value: T} | null>(null)

    function use(value: () => T | null): void {
        const owner = Symbol('page-slot')
        const clear = (): void => {
            if (slot.value?.owner === owner) {
                slot.value = null
            }
        }
        watchEffect(() => {
            const current = value()
            if (current === null) {
                clear()
            }
            else {
                slot.value = {owner, value: current}
            }
        })
        onBeforeUnmount(clear)
    }

    return {current: () => slot.value?.value ?? null, use}
}
