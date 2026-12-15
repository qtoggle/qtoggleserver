import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'

import {apiCall, inBackground, sessionId, setRequestObserver} from './client'
import {clearCredentials, setCredentials} from './credentials'
import {APIError} from './errors'

function jsonResponse(status: number, body: unknown, headers: Record<string, string> = {}): Response {
    return new Response(body === undefined ? null : JSON.stringify(body), {status, headers})
}

function decodeJWTPayload(header: string): Record<string, unknown> {
    const payload = header.replace('Bearer ', '').split('.')[1]!
    return JSON.parse(atob(payload.replace(/-/g, '+').replace(/_/g, '/')))
}

async function callError(promise: Promise<unknown>): Promise<APIError> {
    try {
        await promise
    }
    catch (e) {
        return e as APIError
    }

    throw new Error('call did not fail')
}

describe('apiCall', () => {
    let fetchMock: ReturnType<typeof vi.fn>

    beforeEach(() => {
        fetchMock = vi.fn(async () => jsonResponse(200, {ok: true}))
        vi.stubGlobal('fetch', fetchMock)
    })

    afterEach(() => {
        vi.unstubAllGlobals()
        vi.useRealTimers()
        clearCredentials()
    })

    function lastRequest(): {url: URL, init: RequestInit, headers: Record<string, string>} {
        const [url, init] = fetchMock.mock.lastCall as [URL, RequestInit]
        return {url, init, headers: init.headers as Record<string, string>}
    }

    it('calls the API with the session id and no auth when logged out', async () => {
        expect(await apiCall({path: '/device', query: {a: 1}})).toEqual({ok: true})
        const {url, init, headers} = lastRequest()
        expect(url.pathname).toBe('/api/device')
        expect(url.searchParams.get('a')).toBe('1')
        expect(init.method).toBe('GET')
        expect(headers['Session-Id']).toBe(sessionId)
        expect(headers.Authorization).toBeUndefined()
    })

    it('sends a JSON body', async () => {
        await apiCall({method: 'PATCH', path: '/device', body: {name: 'x'}})
        const {init, headers} = lastRequest()
        expect(init.body).toBe('{"name":"x"}')
        expect(headers['Content-Type']).toBe('application/json')
    })

    it('signs requests when logged in', async () => {
        setCredentials('admin', 'secret')
        await apiCall({path: '/device'})
        const claims = decodeJWTPayload(lastRequest().headers.Authorization!)
        expect(claims).toMatchObject({usr: 'admin', ori: 'consumer', iss: 'qToggle'})
        expect(claims.iat).toBeTypeOf('number')
    })

    it('leaves out iat when the local clock is far from the server clock', async () => {
        setCredentials('admin', 'secret')
        fetchMock.mockResolvedValueOnce(jsonResponse(200, {}, {Date: new Date(Date.now() + 3600e3).toUTCString()}))
        await apiCall({path: '/device'})
        await apiCall({path: '/device'})
        expect(decodeJWTPayload(lastRequest().headers.Authorization!).iat).toBeUndefined()

        fetchMock.mockResolvedValueOnce(jsonResponse(200, {}, {Date: new Date().toUTCString()}))
        await apiCall({path: '/device'})
        await apiCall({path: '/device'})
        expect(decodeJWTPayload(lastRequest().headers.Authorization!).iat).toBeTypeOf('number')
    })

    it('forwards calls to slaves, with the timeout', async () => {
        await apiCall({path: '/ports', slave: 'hub', timeout: 30})
        const {url} = lastRequest()
        expect(url.pathname).toBe('/api/devices/hub/forward/ports')
        expect(url.searchParams.get('timeout')).toBe('30')
    })

    it('returns null for empty responses', async () => {
        fetchMock.mockResolvedValueOnce(jsonResponse(204, undefined))
        expect(await apiCall({method: 'PUT', path: '/prefs', body: {}})).toBeNull()
    })

    it('resolves JSON references', async () => {
        fetchMock.mockResolvedValueOnce(jsonResponse(200, {a: {x: 1}, b: {$ref: '#/a'}}))
        expect(await apiCall({path: '/x'})).toEqual({a: {x: 1}, b: {x: 1}})
    })

    it.each([
        [404, {error: 'no-such-port'}, 'no-such-port', 'Requested port does not exist.'],
        [400, {error: 'invalid-request', details: 'bad id'}, 'invalid-request', 'Invalid request: bad id.'],
        [400, {error: 'invalid-request'}, 'invalid-request', 'Invalid request.'],
        [400, {error: 'invalid-field', field: 'name'}, 'invalid-field', 'Invalid value for "name".'],
        [400, {error: 'malformed-body'}, 'malformed-body', 'Communication error (malformed-body).'],
        [403, {error: 'forbidden', required_level: 'admin'}, 'forbidden', 'Administrator access level required.'],
        [500, {error: 'port-error', message: 'boom'}, 'port-error', 'Port communication error: boom.'],
        [500, {error: 'weird', message: 'Oops'}, 'weird', 'Oops'],
        [500, {error: 'unexpected-error', message: 'boom'}, 'unexpected-error', 'Unexpected error: boom.'],
        [502, {error: 'timeout'}, 'timeout', 'Timeout waiting for a response from the device.'],
        [502, {}, 'unexpected-error', 'Unexpected error while communicating with the server.']
    ])('turns HTTP %i %o into an error', async (status, body, code, pretty) => {
        fetchMock.mockResolvedValueOnce(jsonResponse(status, body))
        const error = await callError(apiCall({path: '/x'}))
        expect(error).toBeInstanceOf(APIError)
        expect(error.status).toBe(status)
        expect(error.code).toBe(code)
        expect(error.pretty).toBe(pretty)
        expect(error.params).not.toHaveProperty('error')
    })

    it('tells the request observer about requests, but not listen requests', async () => {
        const observer = {begin: vi.fn(), end: vi.fn()}
        setRequestObserver(observer)
        await apiCall({path: '/device'})
        await apiCall({path: '/listen', query: {timeout: 1}})
        fetchMock.mockResolvedValueOnce(jsonResponse(404, {error: 'no-such-port'}))
        await callError(apiCall({path: '/ports/x'}))
        setRequestObserver(null)

        expect(observer.begin).toHaveBeenCalledTimes(2)
        expect(observer.end.mock.calls[0]).toEqual([null, false])
        expect(observer.end.mock.calls[1]![0]).toBeInstanceOf(APIError)
    })

    it('marks requests begun in inBackground, and only those', async () => {
        const observer = {begin: vi.fn(), end: vi.fn()}
        setRequestObserver(observer)
        const background = inBackground(() => apiCall({path: '/device'}))
        await apiCall({path: '/ports'})
        await background
        setRequestObserver(null)

        expect(observer.begin.mock.calls).toEqual([[true], [false]])
        expect(observer.end.mock.calls).toContainEqual([null, true])
        expect(observer.end.mock.calls).toContainEqual([null, false])
    })

    it('reports a lost connection', async () => {
        fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'))
        const error = await callError(apiCall({path: '/x'}))
        expect(error.code).toBe('disconnected')
        expect(error.status).toBe(0)
    })

    it('times out', async () => {
        vi.useFakeTimers()
        fetchMock.mockImplementationOnce((_url: URL, init: RequestInit) => new Promise((_, reject) => {
            init.signal!.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))
        }))
        const promise = callError(apiCall({path: '/x', timeout: 5}))
        await vi.advanceTimersByTimeAsync(5000)
        expect((await promise).code).toBe('timeout')
    })
})
