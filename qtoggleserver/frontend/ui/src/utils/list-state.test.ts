import {describe, expect, it} from 'vitest'

import {useListState} from './list-state'

describe('useListState', () => {
    it('gives the same value back under the same key', () => {
        useListState('test:a', '').value = 'b'
        expect(useListState('test:a', '').value).toBe('b')
    })

    it('keeps keys apart', () => {
        useListState('test:b', '').value = 'x'
        expect(useListState('test:c', '').value).toBe('')
    })
})
