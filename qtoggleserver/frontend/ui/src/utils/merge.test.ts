import {describe, expect, it} from 'vitest'

import {mergeChanges} from './merge'

describe('mergeChanges', () => {
    it('takes the changes of both sides, at any depth', () => {
        const base = {a: 1, b: {c: [1], d: 1}, mine: 1, theirs: 1}
        const mine = {a: 2, b: {c: [1], d: 1, e: 1}, theirs: 1}
        expect(mergeChanges<object>(base, mine, {a: 1, b: {c: [2], d: 1}, mine: 1}))
            .toEqual({value: {a: 2, b: {c: [2], d: 1, e: 1}}, conflict: false})
    })

    it('keeps mine where both have changed the same value', () => {
        expect(mergeChanges({a: 1, b: 1}, {a: 2, b: 1}, {a: 3, b: 3})).toEqual({value: {a: 2, b: 3}, conflict: true})
        expect(mergeChanges({a: [1]}, {a: [1, 2]}, {a: [3]})).toEqual({value: {a: [1, 2]}, conflict: true})
        expect(mergeChanges<object>({a: 1}, {}, {a: 2})).toEqual({value: {}, conflict: true})
        expect(mergeChanges<object>({a: 1}, {a: 2}, {})).toEqual({value: {a: 2}, conflict: true})
    })

    it('sees no conflict when both made the same change', () => {
        expect(mergeChanges({a: 1}, {a: 2}, {a: 2})).toEqual({value: {a: 2}, conflict: false})
    })

    it('tells an empty value from a missing one', () => {
        const {value} = mergeChanges<Record<string, unknown>>({b: 1}, {a: undefined, b: 1}, {b: 2})
        expect(Object.keys(value).sort()).toEqual(['a', 'b'])
    })

    it('does not mix objects that must stay whole', () => {
        const [base, mine, theirs] = [{k: 'x', v: 1}, {k: 'x', v: 2}, {k: 'y', v: 1}]
        expect(mergeChanges(base, mine, theirs, value => 'k' in value)).toEqual({value: mine, conflict: true})
    })
})
