export interface Debounced {
    /** Run after `delayMs` without another call. */
    call(): void
    /** Run now if a call is pending. */
    flush(): void
    cancel(): void
}

export function debounce(fn: () => void, delayMs: number): Debounced {
    let timer: ReturnType<typeof setTimeout> | null = null

    function cancel(): void {
        if (timer != null) {
            clearTimeout(timer)
            timer = null
        }
    }

    return {
        call() {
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
