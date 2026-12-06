export interface Debounced {
    /** Run after `delayMs`. */
    call(): void
    /** Run now if a call is pending. */
    flush(): void
    cancel(): void
}

function delayed(fn: () => void, delayMs: number, restart: boolean): Debounced {
    let timer: ReturnType<typeof setTimeout> | null = null

    function cancel(): void {
        if (timer != null) {
            clearTimeout(timer)
            timer = null
        }
    }

    return {
        call() {
            if (timer != null && !restart) {
                return
            }
            cancel()
            timer = setTimeout(() => {
                timer = null
                fn()
            }, delayMs)
        },
        flush() {
            if (timer != null) {
                cancel()
                fn()
            }
        },
        cancel
    }
}

/** Run `delayMs` after the last call. */
export function debounce(fn: () => void, delayMs: number): Debounced {
    return delayed(fn, delayMs, true)
}

/** Run `delayMs` after the first pending call, so steady calls still run every `delayMs`. */
export function throttle(fn: () => void, delayMs: number): Debounced {
    return delayed(fn, delayMs, false)
}
