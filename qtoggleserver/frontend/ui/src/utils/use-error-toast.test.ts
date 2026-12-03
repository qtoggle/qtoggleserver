import {createPinia, setActivePinia} from 'pinia'
import {beforeEach, describe, expect, it, vi} from 'vitest'

import {APIError} from '@/api/errors'
import {useConnectionStore} from '@/stores/connection'

import {errorText, useErrorToast} from './use-error-toast'

const toastAdd = vi.fn()
// Where Nuxt UI's auto-import resolves `useToast`.
vi.mock('@nuxt/ui/runtime/composables/useToast.js', () => ({useToast: () => ({add: toastAdd})}))

describe('useErrorToast', () => {
    beforeEach(() => {
        setActivePinia(createPinia())
        toastAdd.mockClear()
    })

    it('shows the error as a toast while connected', () => {
        useConnectionStore().setStatus('connected')
        useErrorToast()(new Error('boom'))
        expect(toastAdd).toHaveBeenCalledWith({title: 'Error: boom', color: 'error'})
    })

    it('puts the error in the description when there is a title', () => {
        useConnectionStore().setStatus('connected')
        useErrorToast()('x', 'Failed')
        expect(toastAdd).toHaveBeenCalledWith({title: 'Failed', description: 'x', color: 'error'})
    })

    it('stays quiet while disconnected', () => {
        useConnectionStore().setStatus('disconnected')
        useErrorToast()(new Error('boom'))
        expect(toastAdd).not.toHaveBeenCalled()
    })

    it('uses the pretty text of API errors', () => {
        const error = new APIError('forbidden', 403, 'Not allowed')
        expect(errorText(error)).toBe(error.pretty)
    })
})
