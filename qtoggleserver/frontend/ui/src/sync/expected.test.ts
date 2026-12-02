import {afterEach, describe, expect, it, vi} from 'vitest'

import type {ServerEvent} from '@/api/types'

import {expectEvent, isExpectedEvent, matchExpectedEvent} from './expected'

function valueChange(id: string): ServerEvent {
    return {type: 'value-change', params: {id, value: true}}
}

describe('expected events', () => {
    afterEach(() => {
        vi.useRealTimers()
    })

    it('flags the first matching event and resolves with it', async () => {
        const expected = expectEvent('value-change', {id: 'a'})
        const other = valueChange('b')
        const first = valueChange('a')
        const second = valueChange('a')
        for (const event of [other, first, second]) {
            matchExpectedEvent(event)
        }

        expect(isExpectedEvent(other)).toBe(false)
        expect(isExpectedEvent(first)).toBe(true)
        expect(isExpectedEvent(second)).toBe(false)
        await expect(expected.promise).resolves.toBe(first)
    })

    it('times out after 60 seconds by default', async () => {
        vi.useFakeTimers()
        const expected = expectEvent('value-change', {id: 'a'})
        vi.advanceTimersByTime(60000)
        await expect(expected.promise).rejects.toThrow('timeout')

        const late = valueChange('a')
        matchExpectedEvent(late)
        expect(isExpectedEvent(late)).toBe(false)
    })

    it('can be cancelled', async () => {
        const expected = expectEvent('value-change', {id: 'a'})
        expected.cancel()
        await expect(expected.promise).rejects.toThrow('cancelled')
        const event = valueChange('a')
        matchExpectedEvent(event)
        expect(isExpectedEvent(event)).toBe(false)
    })
})
