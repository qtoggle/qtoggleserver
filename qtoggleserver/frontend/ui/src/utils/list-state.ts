import {ref, type Ref} from 'vue'

const states = new Map<string, Ref<unknown>>()

/** A ref that keeps its value for the browser session, so a list shows the same search and sort when it opens again. */
export function useListState<T>(key: string, initial: T): Ref<T> {
    let state = states.get(key) as Ref<T> | undefined
    if (!state) {
        state = ref(initial) as Ref<T>
        states.set(key, state)
    }
    return state
}
