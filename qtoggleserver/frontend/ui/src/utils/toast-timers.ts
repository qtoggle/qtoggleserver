// reka-ui updates a toast's countdown on every frame, which re-renders the whole toast. That keeps slow devices busy
// while a toast shows, so toasts get no reka timer (`duration: 0`), and are closed here instead.
import {watch} from 'vue'

/** How long a toast stays when it gives no duration of its own. */
export const TOAST_DURATION = 5000

/** Pass to `UApp`, so reka never runs a countdown. */
export const TOASTER_PROPS = {duration: 0}

type Toaster = ReturnType<typeof useToast>
type ToastId = string | number

const timers = new Map<ToastId, ReturnType<typeof setTimeout>>()

/** Close the toast after `duration`, starting over if it already had a timer. */
export function closeToastLater(toast: Toaster, id: ToastId, duration = TOAST_DURATION): void {
    clearTimeout(timers.get(id))
    timers.set(id, setTimeout(() => {
        timers.delete(id)
        toast.remove(id)
    }, duration))
}

/** Close toasts that give no duration after `TOAST_DURATION`; those with `duration: 0` stay. Call once. */
export function useToastTimers(): void {
    const toast = useToast()
    watch(() => toast.toasts.value.map(t => t.id), (ids) => {
        for (const t of toast.toasts.value) {
            if (t.duration === undefined && !timers.has(t.id)) {
                closeToastLater(toast, t.id)
            }
        }
        for (const id of timers.keys()) {
            if (!ids.includes(id)) {
                clearTimeout(timers.get(id))
                timers.delete(id)
            }
        }
    }, {immediate: true})
}
