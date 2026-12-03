import {APIError} from '@/api/errors'
import {strings} from '@/strings'
import {formatText} from '@/utils/format'

const EXPRESSION_FIELD_RE = /^(device_)*expression$/

/** The attributes that hold an expression. */
export function isExpressionField(field: string): boolean {
    return EXPRESSION_FIELD_RE.test(field) || field === 'transform_read' || field === 'transform_write'
}

/** For an `invalid-field` error, the field and a message for it; null for any other error. */
export function invalidFieldError(error: unknown): {field: string, message: string} | null {
    if (!(error instanceof APIError) || error.code !== 'invalid-field' || typeof error.params.field !== 'string') {
        return null
    }

    const field = error.params.field
    let message = strings.ports.form.invalidValue
    const details = error.params.details as Record<string, unknown> | null | undefined
    if (isExpressionField(field) && details && typeof details.reason === 'string') {
        const text = strings.attrdefs.expressionReasons[details.reason]
        if (text) {
            message = formatText(text, details)
        }
    }

    return {field, message}
}
