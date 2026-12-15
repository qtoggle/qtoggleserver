import {onScopeDispose, ref, watch} from 'vue'
import type {Ref, WatchSource} from 'vue'

// Requests that end sooner never show the line, so quick ones don't flash it.
const DELAY_MS = 400
const START = 10
const CEILING = 90
const STEP_MS = 200
// The share of the way to the ceiling covered each step, so the bar slows down but never stops or fills.
const STEP_SHARE = 0.08
// Long enough for the line's fill and fade transitions.
const DONE_MS = 400

/** A progress value that creeps up while `active` stays true and fills when it turns false; null while hidden. */
export function useTrickle(active: WatchSource<boolean>): Ref<number | null> {
    const value = ref<number | null>(null)
    let step: ReturnType<typeof setInterval> | undefined
    let timer: ReturnType<typeof setTimeout> | undefined

    function stop(): void {
        clearInterval(step)
        clearTimeout(timer)
    }

    watch(active, (on) => {
        stop()
        if (on) {
            // A line still fading out goes now; the new one shows only if these requests last.
            if (value.value === 100) {
                value.value = null
            }
            timer = setTimeout(() => {
                value.value = START
                step = setInterval(() => {
                    value.value! += (CEILING - value.value!) * STEP_SHARE
                }, STEP_MS)
            }, DELAY_MS)
        }
        else if (value.value !== null) {
            value.value = 100
            timer = setTimeout(() => value.value = null, DONE_MS)
        }
    }, {immediate: true})

    onScopeDispose(stop)

    return value
}
