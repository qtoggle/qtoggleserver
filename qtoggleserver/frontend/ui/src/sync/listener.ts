import {DEFAULT_TIMEOUT} from '@/api/client'
import {listen} from '@/api/endpoints'
import {APIError, makeNetworkError} from '@/api/errors'
import type {ServerEvent} from '@/api/types'

/** Seconds the server waits for events before answering with an empty list. */
export const LISTEN_KEEPALIVE = 60
/** Seconds between retries, after the first few fast ones. */
export const RETRY_INTERVAL = 3
const FAST_RETRY_COUNT = 2

export interface ListenerCallbacks {
    /** Called after every successful response, before its events. */
    onConnected(): void
    onEvents(events: ServerEvent[]): void
    onError(error: APIError, retrySeconds: number): void
}

/**
 * Keeps one `GET /listen` request open at a time. Stopping bumps a generation counter, so responses and timers of
 * a stopped run are dropped. Two runs must never overlap: the server answers a pending listen as soon as another one
 * arrives for the same session, so two runs would keep answering each other as fast as the network allows.
 */
export class Listener {

    private callbacks: ListenerCallbacks
    private generation = 0
    private running = false
    private failing = false
    private errorCount = 0
    private timer: ReturnType<typeof setTimeout> | null = null

    constructor(callbacks: ListenerCallbacks) {
        this.callbacks = callbacks
    }

    get isRunning(): boolean {
        return this.running
    }

    start(): void {
        if (this.running) {
            return
        }

        this.running = true
        this.generation++
        void this.request(true)
    }

    stop(): void {
        this.running = false
        this.generation++
        this.cancelTimer()
    }

    private cancelTimer(): void {
        if (this.timer != null) {
            clearTimeout(this.timer)
            this.timer = null
        }
    }

    private schedule(delayMs: number): void {
        const generation = this.generation
        this.cancelTimer()
        this.timer = setTimeout(() => {
            this.timer = null
            if (generation === this.generation) {
                void this.request(false)
            }
        }, delayMs)
    }

    /** A quick request (1 second) checks the connection; the server registers our session on the first one. */
    private async request(quick: boolean): Promise<void> {
        const generation = this.generation
        const timeout = quick || this.failing ? 1 : LISTEN_KEEPALIVE

        let events: ServerEvent[]
        try {
            events = await listen(timeout, timeout + DEFAULT_TIMEOUT)
        }
        catch (e) {
            if (generation !== this.generation) {
                return
            }

            this.failing = true
            this.errorCount++
            const retrySeconds = this.errorCount <= FAST_RETRY_COUNT ? 1 : RETRY_INTERVAL
            this.schedule(retrySeconds * 1000)
            this.callbacks.onError(e instanceof APIError ? e : makeNetworkError(false), retrySeconds)
            return
        }

        if (generation !== this.generation) {
            return
        }

        this.failing = false
        this.errorCount = 0
        this.schedule(0)

        // Kept apart from the request's try block, so a failing callback can't look like a listen error.
        try {
            this.callbacks.onConnected()
            if (events.length) {
                this.callbacks.onEvents(events)
            }
        }
        catch (e) {
            console.error('handling server events failed', e)
        }
    }

}
