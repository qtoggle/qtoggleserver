import {onBeforeUnmount, type ShallowRef, shallowRef, watchEffect} from 'vue'

export interface PageSlot<T> {
    /** The value the current page set, if any. */
    current: () => T | null
    /** Set the value while the calling component lives. Null leaves the slot empty. */
    use: (value: () => T | null) => void
}

/**
 * Something the current page shows in the app's frame, such as its crumbs. The newest user wins. When it goes, the
 * one before shows again, so a list inside a page can add to the page's crumbs and a fading page can't clear the next.
 */
export function pageSlot<T>(): PageSlot<T> {
    const users = shallowRef<{owner: symbol, value: ShallowRef<T | null>}[]>([])

    function use(value: () => T | null): void {
        const owner = Symbol('page-slot')
        const own = shallowRef<T | null>(null)
        users.value = [...users.value, {owner, value: own}]
        watchEffect(() => {
            own.value = value()
        })
        onBeforeUnmount(() => {
            users.value = users.value.filter(user => user.owner !== owner)
        })
    }

    function current(): T | null {
        for (let i = users.value.length - 1; i >= 0; i--) {
            const value = users.value[i]!.value.value
            if (value !== null) {
                return value
            }
        }
        return null
    }

    return {current, use}
}
