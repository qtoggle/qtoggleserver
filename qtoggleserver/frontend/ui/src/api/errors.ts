import {strings} from '@/strings'

import {KNOWN_ERRORS} from './known-errors'

export type ErrorParams = Record<string, unknown>

const PLACEHOLDER_RE = /%\((\w+)\)s/g

const LEVEL_REQUIRED_TEXTS: Record<string, string> = {
    admin: strings.errors.adminRequired,
    normal: strings.errors.normalRequired,
    viewonly: strings.errors.viewonlyRequired
}

/** An error from an API call. `pretty` is a message fit for the user. */
export class APIError extends Error {

    readonly code: string
    readonly status: number
    readonly pretty: string
    readonly params: ErrorParams

    constructor(code: string, status: number, pretty: string, params: ErrorParams = {}) {
        super(pretty)
        this.name = 'APIError'
        this.code = code
        this.status = status
        this.pretty = pretty
        this.params = params
    }

}

/** Fill in `%(name)s` placeholders, or return `null` if any of them has no value. */
function formatText(text: string, values: ErrorParams): string | null {
    let complete = true
    const result = text.replace(PLACEHOLDER_RE, (_, name: string) => {
        const value = values[name]
        if (value == null || value === '') {
            complete = false
            return ''
        }

        return String(value)
    })

    return complete ? result : null
}

export function makeResponseError(status: number, body: ErrorParams): APIError {
    const code = typeof body.error === 'string' ? body.error : 'unexpected-error'
    const params = {...body}
    delete params.error

    let pretty: string | null = null
    for (const known of KNOWN_ERRORS) {
        if (known.code === code && (known.status == null || known.status === status)) {
            pretty = formatText(known.text, body)
            if (pretty) {
                break
            }
        }
    }

    if (status === 403 && typeof params.required_level === 'string') {
        pretty = LEVEL_REQUIRED_TEXTS[params.required_level] ?? pretty
    }
    if (!pretty && status === 500 && typeof params.message === 'string') {
        pretty = params.message
    }

    return new APIError(code, status, pretty || strings.errors.unexpected, params)
}

export function makeNetworkError(timedOut: boolean): APIError {
    if (timedOut) {
        return new APIError('timeout', 0, strings.errors.timeout)
    }

    return new APIError('disconnected', 0, strings.errors.disconnected)
}
