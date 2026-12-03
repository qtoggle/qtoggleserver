import {APIError} from '@/api/errors'
import {useConnectionStore} from '@/stores/connection'

/** The text to show for a failed request. */
export function errorText(error: unknown): string {
    return error instanceof APIError ? error.pretty : String(error)
}

/**
 * Show a failed request as an error toast, unless the browser is disconnected: the reconnect banner already says what
 * is wrong. With a `title`, the error text goes into the description.
 */
export function useErrorToast(): (error: unknown, title?: string) => void {
    const toast = useToast()
    const connection = useConnectionStore()

    return (error, title) => {
        if (connection.status === 'disconnected') {
            return
        }
        toast.add(title
            ? {title, description: errorText(error), color: 'error'}
            : {title: errorText(error), color: 'error'})
    }
}
