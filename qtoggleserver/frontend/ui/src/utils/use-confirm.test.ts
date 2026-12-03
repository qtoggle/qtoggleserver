import {describe, expect, it} from 'vitest'

import {answerConfirm, confirm, pendingConfirm} from './use-confirm'

const OPTIONS = {title: 'Remove %(name)s?', name: 'X', action: 'Remove'}

describe('confirm', () => {
    it('resolves with the answer and closes', async () => {
        const answer = confirm(OPTIONS)
        expect(pendingConfirm.value?.options).toEqual(OPTIONS)
        answerConfirm(true)
        await expect(answer).resolves.toBe(true)
        expect(pendingConfirm.value).toBeNull()
    })

    it('counts a question that a new one replaces as declined', async () => {
        const first = confirm(OPTIONS)
        const second = confirm({...OPTIONS, name: 'Y'})
        await expect(first).resolves.toBe(false)
        answerConfirm(true)
        await expect(second).resolves.toBe(true)
    })
})
