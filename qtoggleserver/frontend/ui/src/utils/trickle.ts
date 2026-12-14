import {onScopeDispose, ref, watch} from 'vue'
import type {Ref, WatchSource} from 'vue'

const START = 10
const CEILING = 90
const STEP_MS = 200
// The share of the way to the ceiling covered each step, so the bar slows down but never stops or fills.
const STEP_SHARE = 0.08
// Long enough for the line's fill and fade transitions.
const DONE_MS = 400

/** A progress value that creeps up while `active` is true and fills when it turns false; null while hidden. */
export function useTrickle(active: WatchSource<boolean>): Ref<number | null> {
    const value = ref<number | null>(null)
    let step: ReturnType<typeof setInterval> | undefined
    let hide: ReturnType<typeof setTimeout> | undefined

    function stop(): void {
        clearInterval(step)
        clearTimeout(hide)
    }

    watch(active, (on) => {
        stop()
        if (on) {
            value.value = START
            step = setInterval(() => {
                value.value! += (CEILING - value.value!) * STEP_SHARE
            }, STEP_MS)
        }
        else if (value.value !== null) {
            value.value = 100
            hide = setTimeout(() => value.value = null, DONE_MS)
        }
    }, {immediate: true})

    onScopeDispose(stop)

    return value
}
