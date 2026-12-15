import {createPinia, setActivePinia} from 'pinia'
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'

import {APIError} from '@/api/errors'

import {INDICATOR_LOCK_MS, useConnectionStore} from './connection'

describe('connection store indicator', () => {
    beforeEach(() => {
        vi.useFakeTimers()
        setActivePinia(createPinia())
    })

    afterEach(() => {
        vi.useRealTimers()
    })

    it('shows requests in flight, but not for less than the lock time', () => {
        const connection = useConnectionStore()
        connection.requestBegin()
        expect(connection.indicator).toBe('syncing')
        connection.requestEnd(null)
        expect(connection.indicator).toBe('syncing')
        vi.advanceTimersByTime(INDICATOR_LOCK_MS)
        expect(connection.indicator).toBe('ok')
    })

    it('keeps a request error until a new request starts with none pending', () => {
        const connection = useConnectionStore()
        connection.requestBegin()
        connection.requestEnd(new APIError('busy', 503, 'Device is busy.'))
        vi.advanceTimersByTime(INDICATOR_LOCK_MS)
        expect(connection.indicator).toBe('error')
        expect(connection.message).toBe('Device is busy.')

        connection.requestBegin()
        expect(connection.indicator).toBe('syncing')
        connection.requestEnd(null)
        vi.advanceTimersByTime(INDICATOR_LOCK_MS)
        expect(connection.indicator).toBe('ok')
    })

    it('puts disconnection first, and only lets writes through while connected', () => {
        const connection = useConnectionStore()
        connection.requestBegin()
        connection.setStatus('disconnected', new APIError('disconnected', 0, 'Connection lost.'), 3)
        expect(connection.indicator).toBe('disconnected')
        expect(connection.message).toBe('Connection lost.')
        expect(connection.canWrite).toBe(false)

        connection.setStatus('connected')
        expect(connection.canWrite).toBe(true)
    })

    it('leaves background requests out of syncing, but shows their errors', () => {
        const connection = useConnectionStore()
        connection.requestBegin(true)
        expect(connection.indicator).toBe('ok')
        expect(connection.busy).toBe(false)
        connection.requestEnd(new APIError('busy', 503, 'Device is busy.'), true)
        expect(connection.indicator).toBe('error')
    })

    it('reports busy without the lock time', () => {
        const connection = useConnectionStore()
        connection.requestBegin()
        expect(connection.busy).toBe(true)
        connection.requestEnd(null)
        expect(connection.busy).toBe(false)
        expect(connection.indicator).toBe('syncing')
    })
})
