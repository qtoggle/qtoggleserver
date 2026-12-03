import {describe, expect, it} from 'vitest'

import type {DashboardNode, DashboardPanel, DashboardWidget} from '@/api/types'

import {
    addNode, allPanels, changeNode, changeWidget, dragRect, findPlace, fits, locateNode, nameTaken, newWidgetId,
    panelCount, restoreNode, restoreWidget
} from './edit'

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

describe('panelCount', () => {
    it('counts panels at any depth, and none for a group without panels', () => {
        expect(panelCount(roots[0]!)).toBe(2)
        expect(panelCount(roots[1]!)).toBe(1)
        expect(panelCount({type: 'group', name: 'A', children: [{type: 'group', name: 'B', children: []}]})).toBe(0)
        expect(panelCount({type: 'group', name: 'Bare'})).toBe(0)
    })
})

describe('locateNode', () => {
    it('gives a node and its position among its siblings', () => {
        expect(locateNode(roots, ['home', 'kitchen'])).toMatchObject({node: {name: 'Kitchen'}, index: 1})
        expect(locateNode(roots, ['garden'])).toMatchObject({index: 1})
        expect(locateNode(roots, ['home', 'nope'])).toBeNull()
        expect(locateNode(roots, ['garden', 'x'])).toBeNull()
        expect(locateNode(roots, [])).toBeNull()
    })
})

describe('restoreNode', () => {
    const removed = roots[0] as DashboardNode

    it('puts a removed node back at its place, as it was', () => {
        const without = changeNode(roots, ['home', 'living-room'], () => null)
        const living = (roots[0] as {children: DashboardNode[]}).children[0]!
        expect(restoreNode(without, ['home'], living, 0)).toEqual({roots})
        const top = changeNode(roots, ['home'], () => null)
        expect(restoreNode(top, [], removed, 0)).toEqual({roots})
    })

    it('keeps changes made meanwhile and clamps the position', () => {
        const changed = [...changeNode(roots, ['home'], () => null), {type: 'panel', name: 'New'} as DashboardNode]
        const result = restoreNode(changed, [], removed, 5)
        expect(result).toEqual({roots: [{type: 'panel', name: 'Garden'}, {type: 'panel', name: 'New'}, removed]})
    })

    it('refuses when the group is gone or the name is taken now', () => {
        expect(restoreNode([], ['home'], {type: 'panel', name: 'A'}, 0)).toEqual({error: 'group-gone'})
        expect(restoreNode(roots, ['garden'], {type: 'panel', name: 'A'}, 0)).toEqual({error: 'group-gone'})
        expect(restoreNode(roots, [], {type: 'panel', name: 'GARDEN'}, 0)).toEqual({error: 'name-taken'})
    })
})

describe('restoreWidget', () => {
    const widget = (id: string, left: number, top: number, extra = {}): DashboardWidget =>
        ({type: 'TextIndicator', id, label: id, left, top, config: {portId: 'p'}, ...extra})
    const tree = (widgets: DashboardWidget[], size = {width: 4, height: 3}): DashboardNode[] =>
        [{type: 'panel', name: 'P', ...size, keep: 1, widgets} as DashboardNode]
    const only = (result: ReturnType<typeof restoreWidget>): DashboardPanel => {
        if ('error' in result) {
            throw new Error(result.error)
        }
        return result.roots[0] as DashboardPanel
    }

    it('puts a removed widget back at its place and position, as it was', () => {
        const [a, b, c] = [widget('a', 0, 0), widget('b', 1, 0), widget('c', 2, 0)]
        const result = restoreWidget(tree([a!, c!]), ['p'], b!, 1)
        expect(result).toEqual({roots: tree([a!, b!, c!])})
        expect(only(result)).toMatchObject({keep: 1})
    })

    it('moves it to a free spot when its own is taken now, and grows the panel if full', () => {
        const taken = restoreWidget(tree([widget('x', 0, 0)]), ['p'], widget('a', 0, 0), 0)
        expect(only(taken).widgets?.map(w => [w.id, w.left, w.top])).toEqual([['a', 1, 0], ['x', 0, 0]])
        const row = [widget('x', 0, 0, {width: 2, height: 1}), widget('y', 2, 0, {width: 2, height: 1})]
        const full = tree(row, {width: 4, height: 1})
        const grown = only(restoreWidget(full, ['p'], widget('a', 0, 0), 2))
        expect(grown).toMatchObject({width: 4, height: 2})
        expect(grown.widgets?.at(-1)).toMatchObject({id: 'a', left: 0, top: 1})
    })

    it('leaves the tree alone when the widget is already there, and refuses when the panel is gone', () => {
        const there = tree([widget('a', 0, 0)])
        expect(restoreWidget(there, ['p'], widget('a', 0, 0), 0)).toEqual({roots: there})
        expect(only(restoreWidget(there, ['p'], widget('a', 0, 0), 0))).toBe(there[0])
        expect(restoreWidget(there, ['q'], widget('a', 0, 0), 0)).toEqual({error: 'panel-gone'})
        expect(restoreWidget(roots, ['home'], widget('a', 0, 0), 0)).toEqual({error: 'panel-gone'})
    })

    it('uses the given size for the widget and the others', () => {
        const wide = (w: {id: string}): {width: number, height: number} => ({width: w.id === 'a' ? 3 : 1, height: 1})
        const result = restoreWidget(tree([widget('x', 2, 0)]), ['p'], widget('a', 0, 0), 0, wide)
        expect(only(result).widgets?.[0]).toMatchObject({id: 'a', left: 0, top: 1})
    })
})
