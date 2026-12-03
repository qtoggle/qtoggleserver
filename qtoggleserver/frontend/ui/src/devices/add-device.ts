import {APIError} from '@/api/errors'

const RETRY_API_ERROR_CODES = ['no-such-function', 'invalid-device']

// The old UI's URL check, copied so the same addresses are accepted.
const VALID_URL_RE = new RegExp(
    '^(?:(?:http|https)://)(?:\\S+(?::\\S*)?@)?(?:(?:(?:[1-9]\\d?|1\\d\\d|2[01]\\d' +
    '|22[0-3])(?:\\.(?:1?\\d{1,2}|2[0-4]\\d|25[0-5])){2}(?:\\.(?:[0-9]\\d?|1\\d\\d' +
    '|2[0-4]\\d|25[0-4]))|(?:(?:[a-z_\\u00a1-\\uffff0-9]+-?)*[a-z\\u00a1-\\uffff0-9]+)' +
    '(?:\\.(?:[a-z_\\u00a1-\\uffff0-9]+-?)*[a-z_\\u00a1-\\uffff0-9]+)*(?:\\.?' +
    '(?:[a-z_\\u00a1-\\uffff]*)))|localhost)(?::\\d{1,5})?(?:(/|\\?|#)[^\\s]*)?$',
    'i'
)

export function isValidDeviceUrl(url: string): boolean {
    return VALID_URL_RE.test(url)
}

export interface DeviceAddress {
    scheme: string
    host: string
    port: number
    path: string
    /** Empty, or starting with `?`. */
    search: string
    /** From the URL's credentials, if any. */
    password: string
}

/** Split a valid URL into what `POST /devices` takes. */
export function parseDeviceUrl(text: string): DeviceAddress {
    const url = new URL(text)
    const scheme = url.protocol.replace(':', '')

    return {
        scheme,
        host: url.hostname,
        port: url.port ? parseInt(url.port, 10) : scheme === 'https' ? 443 : 80,
        path: url.pathname || '/',
        search: url.search,
        password: decodeURIComponent(url.password)
    }
}

/** The request body for `POST /devices`. The query is part of the path, and a typed password wins over a URL one. */
export function addDeviceBody(address: DeviceAddress, password: string): Record<string, unknown> {
    return {
        scheme: address.scheme,
        host: address.host,
        port: address.port,
        path: address.path + address.search,
        admin_password: password || address.password
    }
}

/** The old UI tried `/api` when a URL without a path did not reach a qToggle device. Null means do not retry. */
export function retryAddress(address: DeviceAddress, error: unknown): DeviceAddress | null {
    const retry = error instanceof APIError && address.path === '/' &&
        (error.status === 404 || RETRY_API_ERROR_CODES.includes(error.code))

    return retry ? {...address, path: '/api'} : null
}

/** The URL of a slave device, as shown in its form. The default port is left out. */
export function deviceUrl(slave: {scheme: string, host: string, port: number, path: string}): string {
    const defaultPort = slave.port === (slave.scheme === 'https' ? 443 : 80)
    const path = slave.path && !slave.path.startsWith('/') ? `/${slave.path}` : slave.path

    return `${slave.scheme}://${slave.host}${defaultPort || slave.port == null ? '' : `:${slave.port}`}${path}`
}
