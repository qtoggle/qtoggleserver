import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import type {Mock} from 'vitest'

import {listen} from '@/api/endpoints'
import {APIError} from '@/api/errors'
import type {ServerEvent} from '@/api/types'

import {LISTEN_KEEPALIVE, Listener} from './listener'
import type {ListenerCallbacks} from './listener'

vi.mock('@/api/endpoints', () => ({listen: vi.fn()}))

const listenMock = vi.mocked(listen)

/** A listen request the test answers by hand. */
interface PendingRequest {
    timeout: number
    resolve(events: ServerEvent[]): void
    reject(error: Error): void
}

const VALUE_EVENT: ServerEvent = {type: 'value-change', params: {id: 'p1', value: 1}}

describe('Listener', () => {
    let requests: PendingRequest[]
    let callbacks: {[K in keyof ListenerCallbacks]: Mock<ListenerCallbacks[K]>}
    let listener: Listener

    beforeEach(() => {
        vi.useFakeTimers()
        requests = []
        listenMock.mockImplementation((timeout: number) => new Promise((resolve, reject) => {
            requests.push({timeout, resolve, reject})
        }))
        callbacks = {onConnected: vi.fn(), onEvents: vi.fn(), onError: vi.fn()}
        listener = new Listener(callbacks)
    })

    afterEach(() => {
        listener.stop()
        vi.useRealTimers()
        listenMock.mockReset()
    })

    async function answer(events: ServerEvent[]): Promise<void> {
        requests.at(-1)!.resolve(events)
        await vi.advanceTimersByTimeAsync(0)
    }

    async function fail(): Promise<void> {
        requests.at(-1)!.reject(new APIError('disconnected', 0, 'lost'))
        await vi.advanceTimersByTimeAsync(0)
    }

    it('starts with a quick request, then waits for events', async () => {
        listener.start()
        expect(requests).toHaveLength(1)
        expect(requests[0]!.timeout).toBe(1)

        await answer([])
        expect(callbacks.onConnected).toHaveBeenCalledOnce()
        expect(callbacks.onEvents).not.toHaveBeenCalled()
        expect(requests).toHaveLength(2)
        expect(requests[1]!.timeout).toBe(LISTEN_KEEPALIVE)

        await answer([VALUE_EVENT])
        expect(callbacks.onEvents).toHaveBeenCalledWith([VALUE_EVENT])
        expect(requests).toHaveLength(3)
    })

    it('retries fast twice, then every 3 seconds, with quick requests', async () => {
        listener.start()
        await fail()
        expect(callbacks.onError).toHaveBeenLastCalledWith(expect.any(APIError), 1)
        expect(requests).toHaveLength(1)
        await vi.advanceTimersByTimeAsync(1000)
        expect(requests).toHaveLength(2)
        expect(requests[1]!.timeout).toBe(1)

        await fail()
        expect(callbacks.onError).toHaveBeenLastCalledWith(expect.any(APIError), 1)
        await vi.advanceTimersByTimeAsync(1000)

        await fail()
        expect(callbacks.onError).toHaveBeenLastCalledWith(expect.any(APIError), 3)
        await vi.advanceTimersByTimeAsync(2999)
        expect(requests).toHaveLength(3)
        await vi.advanceTimersByTimeAsync(1)
        expect(requests).toHaveLength(4)

        await answer([])
        expect(callbacks.onConnected).toHaveBeenCalledOnce()
        expect(requests[4]!.timeout).toBe(LISTEN_KEEPALIVE)
    })

    it('drops a response that arrives after stop', async () => {
        listener.start()
        listener.stop()
        await answer([VALUE_EVENT])
        expect(callbacks.onConnected).not.toHaveBeenCalled()
        expect(callbacks.onEvents).not.toHaveBeenCalled()
        expect(requests).toHaveLength(1)
    })

    it('never runs two loops after a restart during a request', async () => {
        listener.start()
        const oldRequest = requests[0]!
        listener.stop()
        listener.start()
        expect(requests).toHaveLength(2)

        oldRequest.resolve([VALUE_EVENT])
        await vi.advanceTimersByTimeAsync(0)
        expect(callbacks.onEvents).not.toHaveBeenCalled()
        expect(requests).toHaveLength(2)

        await answer([])
        await vi.advanceTimersByTimeAsync(1000)
        expect(requests).toHaveLength(3)
    })

    it('drops a scheduled retry after a restart', async () => {
        listener.start()
        await fail()
        listener.stop()
        listener.start()
        expect(requests).toHaveLength(2)
        await vi.advanceTimersByTimeAsync(5000)
        expect(requests).toHaveLength(2)
    })

    it('keeps listening when a callback throws', async () => {
        const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
        callbacks.onEvents.mockImplementation(() => {
            throw new Error('bug')
        })
        listener.start()
        await answer([VALUE_EVENT])
        expect(callbacks.onError).not.toHaveBeenCalled()
        expect(requests).toHaveLength(2)
        consoleError.mockRestore()
    })
})
