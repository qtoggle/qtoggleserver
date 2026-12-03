import {describe, expect, it} from 'vitest'

import type {DashboardNode, DashboardPanel} from '@/api/types'

import {addNode, allPanels, changeNode, changeWidget, dragRect, findPlace, fits, nameTaken, newWidgetId} from './edit'

const roots: DashboardNode[] = [
    {type: 'group', name: 'Home', children: [
        {type: 'panel', name: 'Living Room', extra: 1}, {type: 'panel', name: 'Kitchen'}
    ]},
    {type: 'panel', name: 'Garden'}
]

describe('changeNode', () => {
    it('replaces or removes a nested node and keeps the rest as is', () => {
        const renamed = changeNode(roots, ['home', 'living-room'], n => ({...n, name: 'Lounge'}))
        expect(renamed[0]).toMatchObject({children: [{name: 'Lounge', extra: 1}, {name: 'Kitchen'}]})
        expect(renamed[1]).toBe(roots[1])
        expect((roots[0] as {children: {name: string}[]}).children[0]!.name).toBe('Living Room')
        expect(changeNode(roots, ['garden'], () => null)).toHaveLength(1)
    })
})

describe('nameTaken', () => {
    it('checks siblings only, by id, ignoring the node itself', () => {
        expect(nameTaken(roots, ['home'], 'living room', 'kitchen')).toBe(true)
        expect(nameTaken(roots, ['home'], 'Kitchen', 'kitchen')).toBe(false)
        expect(nameTaken(roots, ['home'], 'Kitchen')).toBe(true)
        expect(nameTaken(roots, ['home'], 'Garden')).toBe(false)
        expect(nameTaken(roots, [], 'garden')).toBe(true)
    })
})

describe('addNode and allPanels', () => {
    it('adds at the top or into a group', () => {
        const panel = {type: 'panel', name: 'New'} as const
        expect(addNode(roots, [], panel).at(-1)).toBe(panel)
        expect(addNode(roots, ['home'], panel)[0]).toMatchObject({children: [{}, {}, {name: 'New'}]})
    })

    it('lists every panel with its path and names', () => {
        expect(allPanels(roots)).toEqual([
            {path: ['home', 'living-room'], names: ['Home', 'Living Room']},
            {path: ['home', 'kitchen'], names: ['Home', 'Kitchen']},
            {path: ['garden'], names: ['Garden']}
        ])
    })
})

describe('changeWidget', () => {
    it('changes or removes one widget', () => {
        const panel: DashboardPanel = {type: 'panel', name: 'P', widgets: [
            {type: 'A', id: 'a', left: 0, top: 0}, {type: 'B', id: 'b', left: 1, top: 0}
        ]}
        expect(changeWidget(panel, 'a', w => ({...w, left: 2})).widgets![0]!.left).toBe(2)
        expect(changeWidget(panel, 'b', () => null).widgets).toHaveLength(1)
    })
})

describe('fits and dragRect', () => {
    const start = {left: 1, top: 1, width: 2, height: 1}

    it('keeps widgets inside the panel and apart', () => {
        expect(fits(start, 4, 4, [])).toBe(true)
        expect(fits({...start, left: 3}, 4, 4, [])).toBe(false)
        expect(fits(start, 4, 4, [{left: 2, top: 1, width: 1, height: 1}])).toBe(false)
        expect(fits(start, 4, 4, [{left: 3, top: 1, width: 1, height: 1}])).toBe(true)
    })

    it('moves and resizes in whole cells within bounds', () => {
        expect(dragRect(start, 5, -5, 'move', 4, 4)).toEqual({left: 2, top: 0, width: 2, height: 1})
        expect(dragRect(start, -5, 2, 'resize', 4, 4)).toEqual({left: 1, top: 1, width: 1, height: 3})
    })
})

describe('findPlace', () => {
    it('takes the first free spot, row by row', () => {
        const others = [{left: 0, top: 0, width: 2, height: 1}]
        expect(findPlace({width: 1, height: 1}, 3, 3, others)).toEqual({left: 2, top: 0, columns: 3, rows: 3})
        expect(findPlace({width: 2, height: 1}, 3, 3, others)).toEqual({left: 0, top: 1, columns: 3, rows: 3})
    })

    it('grows the panel when nothing is free', () => {
        const others = [{left: 0, top: 0, width: 2, height: 2}]
        expect(findPlace({width: 1, height: 2}, 2, 2, others)).toEqual({left: 0, top: 2, columns: 2, rows: 4})
        expect(findPlace({width: 3, height: 1}, 2, 1, [])).toEqual({left: 0, top: 0, columns: 3, rows: 1})
    })
})

describe('newWidgetId', () => {
    it('makes 8 hex digits and skips taken ids', () => {
        const panels: DashboardNode[] = [{type: 'group', name: 'G', children: [
            {type: 'panel', name: 'P', widgets: [{type: 'X', id: '00000000', left: 0, top: 0}]}
        ]}]
        const values = [0, 0.5]
        expect(newWidgetId(panels, () => values.shift()!)).toBe('80000000')
    })
})
