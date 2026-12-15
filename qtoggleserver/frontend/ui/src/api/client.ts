import {apiBase} from '@/config'

import {getCredentials} from './credentials'
import {makeJWT, randomHex} from './crypto'
import {APIError, makeNetworkError, makeResponseError} from './errors'
import type {ErrorParams} from './errors'
import {resolveJSONRefs} from './json-refs'

export type Method = 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE'
export type Query = Record<string, string | number | boolean>

export interface APICallOptions {
    method?: Method
    path: string
    query?: Query
    body?: unknown
    /** In seconds. */
    timeout?: number
    /** Forward the call to this slave device. */
    slave?: string | null
}

export const DEFAULT_TIMEOUT = 10

/** The server's default `core.max_client_time_skew`, in milliseconds. */
const MAX_TIME_SKEW = 300 * 1000

/** Identifies this browser tab to the server, which keeps one listen event queue per session. */
export const sessionId = `qtoggleserverui-${randomHex(8)}`

/** Server time minus local time, from the last response's `Date` header. */
let serverTimeOffset: number | null = null

export interface RequestObserver {
    begin(background: boolean): void
    end(error: APIError | null, background: boolean): void
}

let requestObserver: RequestObserver | null = null
let backgroundDepth = 0

/** Get told when each request starts and ends, for the status indicator. Listen requests are left out. */
export function setRequestObserver(observer: RequestObserver | null): void {
    requestObserver = observer
}

/**
 * Mark the requests `start` begins right away as background work, such as reloads and polling, which the request line
 * leaves out. Requests begun after an `await` in it are not marked.
 */
export function inBackground<T>(start: () => T): T {
    backgroundDepth++
    try {
        return start()
    }
    finally {
        backgroundDepth--
    }
}

/** Whether the local clock is known to be far from the server's. */
export function isClockSkewed(): boolean {
    return serverTimeOffset != null && Math.abs(serverTimeOffset) >= MAX_TIME_SKEW
}

function makeAuthHeader(username: string, passwordHash: string): string {
    const claims: Record<string, string | number> = {usr: username, ori: 'consumer', iss: 'qToggle'}

    // With a wrong local clock, a sent `iat` would be rejected; without one, the server skips the check.
    if (!isClockSkewed()) {
        claims.iat = Math.round(Date.now() / 1000)
    }

    return `Bearer ${makeJWT(claims, passwordHash)}`
}

function updateServerTimeOffset(dateHeader: string | null): void {
    const serverTime = dateHeader ? Date.parse(dateHeader) : NaN
    if (!Number.isNaN(serverTime)) {
        serverTimeOffset = serverTime - Date.now()
    }
}

async function readBody(response: Response): Promise<unknown> {
    const text = await response.text()
    if (!text) {
        return null
    }

    try {
        return JSON.parse(text)
    }
    catch {
        return null
    }
}

export async function apiCall<T = unknown>(options: APICallOptions): Promise<T> {
    const observer = options.path === '/listen' ? null : requestObserver
    const background = backgroundDepth > 0
    observer?.begin(background)
    try {
        const result = await request<T>(options)
        observer?.end(null, background)
        return result
    }
    catch (e) {
        observer?.end(e instanceof APIError ? e : null, background)
        throw e
    }
}

async function request<T>(options: APICallOptions): Promise<T> {
    const {method = 'GET', body, timeout = DEFAULT_TIMEOUT, slave} = options
    let path = options.path
    const query = {...options.query}

    if (slave) {
        path = `/devices/${encodeURIComponent(slave)}/forward${path}`
        // The master must wait for the slave as long as we wait for the master.
        if (options.timeout && query.timeout == null) {
            query.timeout = options.timeout
        }
    }

    const url = new URL(apiBase + path, window.location.href)
    for (const [key, value] of Object.entries(query)) {
        url.searchParams.set(key, String(value))
    }

    const headers: Record<string, string> = {'Session-Id': sessionId}
    const credentials = getCredentials()
    if (credentials) {
        headers.Authorization = makeAuthHeader(credentials.username, credentials.passwordHash)
    }
    if (body !== undefined) {
        headers['Content-Type'] = 'application/json'
    }

    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeout * 1000)
    let response: Response
    let data: unknown
    try {
        response = await fetch(url, {
            method,
            headers,
            body: body === undefined ? undefined : JSON.stringify(body),
            cache: 'no-store',
            signal: controller.signal
        })
        data = await readBody(response)
    }
    catch {
        throw makeNetworkError(controller.signal.aborted)
    }
    finally {
        clearTimeout(timer)
    }

    updateServerTimeOffset(response.headers.get('Date'))

    if (!response.ok) {
        const params = data && typeof data === 'object' && !Array.isArray(data) ? data as ErrorParams : {}
        throw makeResponseError(response.status, params)
    }

    return resolveJSONRefs(data) as T
}
