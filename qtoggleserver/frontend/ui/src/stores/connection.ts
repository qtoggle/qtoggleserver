import {defineStore} from 'pinia'
import {ref} from 'vue'

import type {APIError} from '@/api/errors'

export type ConnectionStatus = 'idle' | 'connecting' | 'connected' | 'disconnected'

export const useConnectionStore = defineStore('connection', () => {
    const status = ref<ConnectionStatus>('idle')
    const error = ref<APIError | null>(null)
    /** Seconds until the next reconnect attempt, while disconnected. */
    const retrySeconds = ref(0)

    function setStatus(newStatus: ConnectionStatus, newError: APIError | null = null, retry = 0): void {
        status.value = newStatus
        error.value = newError
        retrySeconds.value = retry
    }

    return {status, error, retrySeconds, setStatus}
})
