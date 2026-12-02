import type {ServerEvent} from '@/api/types'

/** How long to wait for an expected event, as in the old UI. */
export const DEFAULT_EXPECT_TIMEOUT = 60000

interface Expectation {
    type: ServerEvent['type']
    params: Record<string, unknown>
    resolve(event: ServerEvent): void
    reject(error: Error): void
    timer: ReturnType<typeof setTimeout>
}

export interface ExpectedEvent {
    /** Resolves with the event; rejects on timeout or cancel. */
    promise: Promise<ServerEvent>
    cancel(): void
}

const expectations = new Set<Expectation>()
const expectedEvents = new WeakSet<ServerEvent>()

/**
 * Mark an event this session's own action will cause, such as the `port-update` after changing a port. The event is
 * then flagged as expected, so no toast tells the user about their own change.
 */
export function expectEvent(
    type: ServerEvent['type'], params: Record<string, unknown> = {}, timeoutMs = DEFAULT_EXPECT_TIMEOUT
): ExpectedEvent {
    let expectation!: Expectation
    const promise = new Promise<ServerEvent>((resolve, reject) => {
        expectation = {type, params, resolve, reject, timer: setTimeout(() => {
            expectations.delete(expectation)
            reject(new Error(`timeout waiting for expected ${type} event`))
        }, timeoutMs)}
    })
    // Callers often only want the flag, not the promise.
    promise.catch(() => {})
    expectations.add(expectation)

    return {
        promise,
        cancel() {
            if (expectations.delete(expectation)) {
                clearTimeout(expectation.timer)
                expectation.reject(new Error('expected event cancelled'))
            }
        }
    }
}

/** Flag the event if something expects it. Each expectation matches one event. */
export function matchExpectedEvent(event: ServerEvent): void {
    const params = event.params as Record<string, unknown>
    for (const expectation of expectations) {
        if (expectation.type === event.type &&
            Object.entries(expectation.params).every(([key, value]) => params[key] === value)) {
            expectations.delete(expectation)
            clearTimeout(expectation.timer)
            expectedEvents.add(event)
            expectation.resolve(event)
            return
        }
    }
}

export function isExpectedEvent(event: ServerEvent): boolean {
    return expectedEvents.has(event)
}
