import {useEventListener} from '@vueuse/core'
import {ref} from 'vue'
import {onBeforeRouteLeave, onBeforeRouteUpdate} from 'vue-router'

/**
 * Ask before leaving the page, or closing the tab, while `isDirty()` holds. `pending` is true while the question
 * waits for an answer; show it with `LeaveModal`.
 */
export function useLeaveGuard(isDirty: () => boolean) {
    const answer = ref<((leave: boolean) => void) | null>(null)

    function respond(leave: boolean): void {
        answer.value?.(leave)
        answer.value = null
    }

    function ask(): boolean | Promise<boolean> {
        if (!isDirty()) {
            return true
        }

        return new Promise((resolve) => {
            answer.value = resolve
        })
    }

    onBeforeRouteLeave(ask)
    onBeforeRouteUpdate(ask)
    useEventListener(window, 'beforeunload', (event) => {
        if (isDirty()) {
            event.preventDefault()
        }
    })

    return {pending: () => !!answer.value, respond}
}
