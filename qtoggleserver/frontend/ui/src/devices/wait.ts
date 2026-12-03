import {ref, watch} from 'vue'
import type {Ref} from 'vue'

export class WaitTimeoutError extends Error {}
export class WaitCancelledError extends Error {}

export interface Waiting {
    /** Resolves once the condition holds; rejects when time runs out or on `cancel()`. */
    promise: Promise<void>
    cancel(): void
}

/** Wait for a reactive condition, as the old UI waited for a device to go offline or come online. */
export function waitUntil(condition: () => boolean, timeoutMs: number): Waiting {
    let finish!: (error: Error | null) => void
    const promise = new Promise<void>((resolve, reject) => {
        let done = false
        const timer = setTimeout(() => finish(new WaitTimeoutError()), timeoutMs)
        const stop = watch(condition, (holds) => {
            if (holds) {
                finish(null)
            }
        })
        finish = (error) => {
            if (!done) {
                done = true
                clearTimeout(timer)
                stop()
                return error ? reject(error) : resolve()
            }
        }
        // The watcher only reports changes, and the condition may hold already.
        if (condition()) {
            finish(null)
        }
    })

    return {promise, cancel: () => finish(new WaitCancelledError())}
}

/** A flag that turns on when the condition holds, even briefly, and stays on. */
export function trackOccurrence(condition: () => boolean): {seen: Ref<boolean>, stop: () => void} {
    const seen = ref(false)
    const stop = watch(condition, (holds) => {
        if (holds) {
            seen.value = true
        }
    }, {immediate: true, flush: 'sync'})

    return {seen, stop}
}
