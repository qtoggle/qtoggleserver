import {defineStore} from 'pinia'
import {computed, ref} from 'vue'

import type {APIError} from '@/api/errors'

export type ConnectionStatus = 'idle' | 'connecting' | 'connected' | 'disconnected'
export type Indicator = 'ok' | 'syncing' | 'error' | 'disconnected'

/** How long a non-OK indicator state stays at least, so quick requests don't make it flicker. */
export const INDICATOR_LOCK_MS = 500

export const useConnectionStore = defineStore('connection', () => {
    const status = ref<ConnectionStatus>('idle')
    const error = ref<APIError | null>(null)
    /** Seconds until the next reconnect attempt, while disconnected. */
    const retrySeconds = ref(0)
    /** Requests in flight, not counting listen requests. */
    const pendingRequests = ref(0)
    /** The ones the user waits for; background ones don't show as syncing. */
    const foregroundRequests = ref(0)
    /** The last failed request's error; cleared when a request starts with none pending. */
    const requestError = ref<APIError | null>(null)

    /** Writes only make sense while connected. */
    const canWrite = computed(() => status.value === 'connected')

    /** The worst current state, in the old UI's order: disconnected, failed request, requests in flight. */
    const liveIndicator = computed<Indicator>(() => {
        if (status.value === 'disconnected') {
            return 'disconnected'
        }
        if (requestError.value) {
            return 'error'
        }

        return foregroundRequests.value > 0 ? 'syncing' : 'ok'
    })
    /** Syncing right now, without the indicator's lock; the status icon adds its own delay. */
    const busy = computed(() => liveIndicator.value === 'syncing')

    const indicator = ref<Indicator>('ok')
    let lockedUntil = 0
    let unlockTimer: ReturnType<typeof setTimeout> | null = null

    function updateIndicator(): void {
        const next = liveIndicator.value
        const remaining = lockedUntil - Date.now()
        if (next === 'ok' && indicator.value !== 'ok' && remaining > 0) {
            unlockTimer ??= setTimeout(() => {
                unlockTimer = null
                updateIndicator()
            }, remaining)
            return
        }

        if (next !== 'ok' && next !== indicator.value) {
            lockedUntil = Date.now() + INDICATOR_LOCK_MS
        }
        indicator.value = next
    }

    function setStatus(newStatus: ConnectionStatus, newError: APIError | null = null, retry = 0): void {
        status.value = newStatus
        error.value = newError
        retrySeconds.value = retry
        updateIndicator()
    }

    function requestBegin(background = false): void {
        if (pendingRequests.value === 0) {
            requestError.value = null
        }
        pendingRequests.value++
        if (!background) {
            foregroundRequests.value++
        }
        updateIndicator()
    }

    function requestEnd(failure: APIError | null, background = false): void {
        pendingRequests.value = Math.max(0, pendingRequests.value - 1)
        if (!background) {
            foregroundRequests.value = Math.max(0, foregroundRequests.value - 1)
        }
        if (failure) {
            requestError.value = failure
        }
        updateIndicator()
    }

    /** What the indicator tells the user when clicked. */
    const message = computed(() => {
        switch (indicator.value) {
            case 'disconnected':
                return error.value?.pretty ?? null
            case 'error':
                return requestError.value?.pretty ?? null
            default:
                return null
        }
    })

    return {
        status, error, retrySeconds, pendingRequests, requestError, canWrite, indicator, busy, message,
        setStatus, requestBegin, requestEnd
    }
})
