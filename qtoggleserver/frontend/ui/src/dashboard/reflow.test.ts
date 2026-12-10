import {describe, expect, it} from 'vitest'

import type {ReflowItem} from './reflow'
import {reflow, reflowColumns} from './reflow'

function item(id: string, left: number, top: number, width = 1, height = 1, fixed = false): ReflowItem {
    return {id, left, top, width, height, fixed}
}

function layout(items: ReflowItem[], columns: number): Record<string, number[]> {
    const {rects} = reflow(items, columns)
    return Object.fromEntries([...rects].map(([id, r]) => [id, [r.left, r.top, r.width, r.height]]))
}

describe('reflowColumns', () => {
    it('keeps the panel columns while cells are big enough', () => {
        expect(reflowColumns(640, 8, [], 64)).toBe(8)
    })

    it('uses as many columns as fit at the smallest cell', () => {
        expect(reflowColumns(360, 8, [], 64)).toBe(5)
    })

    it('never goes below the widest fixed-size widget', () => {
        expect(reflowColumns(100, 8, [item('a', 0, 0, 3, 1, true)], 64)).toBe(3)
    })
})

describe('reflow', () => {
    it('moves a row of widgets into pieces that fit, in reading order', () => {
        const items = [item('a', 0, 0, 2), item('b', 2, 0, 2), item('c', 4, 0, 2), item('d', 6, 0, 2)]
        expect(layout(items, 5)).toEqual({a: [0, 0, 2, 1], b: [2, 0, 2, 1], c: [0, 1, 2, 1], d: [2, 1, 2, 1]})
        expect(reflow(items, 5).columns).toBe(4)
    })

    it('keeps a block that fits in one piece, with its own arrangement', () => {
        // A 4x2 chart on the left and two stacked buttons on the right.
        const items = [item('chart', 0, 0, 4, 2), item('up', 4, 0), item('down', 4, 1)]
        expect(layout(items, 4)).toEqual({chart: [0, 0, 4, 2], up: [0, 2, 1, 1], down: [0, 3, 1, 1]})
    })

    it('keeps rows apart that no widget crosses', () => {
        const items = [item('a', 0, 0, 3), item('b', 3, 0, 3), item('c', 0, 1, 6)]
        expect(layout(items, 3)).toEqual({a: [0, 0, 3, 1], b: [0, 1, 3, 1], c: [0, 2, 3, 1]})
    })

    it('makes a single widget wider than the room narrower', () => {
        expect(layout([item('wide', 0, 0, 6, 2)], 4)).toEqual({wide: [0, 0, 4, 2]})
    })

    it('packs pieces next to each other, dropping empty space', () => {
        const items = [item('a', 1, 1), item('b', 7, 5), item('c', 0, 6, 2)]
        expect(layout(items, 2)).toEqual({a: [0, 0, 1, 1], b: [1, 0, 1, 1], c: [0, 1, 2, 1]})
    })

    it('gives an empty panel one row', () => {
        expect(reflow([], 3)).toEqual({rects: new Map(), columns: 1, rows: 1})
    })
})
