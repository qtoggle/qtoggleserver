import {describe, expect, it} from 'vitest'

import type {DashboardNode} from '@/api/types'

import {defaultPanelPath, nameToId, pathOf, resolvePath, sortedChildren} from './tree'

const ROOTS: DashboardNode[] = [
    {type: 'group', name: 'Living Room', children: [
        {type: 'panel', name: 'Lights'},
        {type: 'group', name: 'Sub', children: [{type: 'panel', name: 'Deep'}]}
    ]},
    {type: 'panel', name: 'Overview'}
]

describe('dashboard tree', () => {
    it('makes ids from names like the old UI', () => {
        expect(nameToId('Living Room')).toBe('living-room')
        expect(nameToId('Ground floor / Hall #2')).toBe('ground-floor-hall-2')
    })

    it('resolves id paths', () => {
        expect(resolvePath(ROOTS, [])).toEqual({node: null, trail: []})
        const deep = resolvePath(ROOTS, ['living-room', 'sub', 'deep'])!
        expect(deep.node?.name).toBe('Deep')
        expect(pathOf(deep.trail)).toEqual(['living-room', 'sub', 'deep'])
        expect(resolvePath(ROOTS, ['living-room', 'nope'])).toBeNull()
        expect(resolvePath(ROOTS, ['overview', 'below-a-panel'])).toBeNull()
    })

    it('sorts children naturally', () => {
        const nodes: DashboardNode[] = ['Panel 10', 'panel 2', 'Attic'].map(name => ({type: 'panel', name}))
        expect(sortedChildren(nodes).map(n => n.name)).toEqual(['Attic', 'panel 2', 'Panel 10'])
    })

    it('only accepts a default path that leads to a panel', () => {
        expect(defaultPanelPath(ROOTS, ['living-room', 'lights'])).toEqual(['living-room', 'lights'])
        expect(defaultPanelPath(ROOTS, ['living-room'])).toBeNull()
        expect(defaultPanelPath(ROOTS, ['gone'])).toBeNull()
        expect(defaultPanelPath(ROOTS, 'living-room')).toBeNull()
        expect(defaultPanelPath(ROOTS, null)).toBeNull()
    })
})
