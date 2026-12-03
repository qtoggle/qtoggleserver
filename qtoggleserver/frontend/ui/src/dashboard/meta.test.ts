import {describe, expect, it} from 'vitest'

import type {DashboardNode} from '@/api/types'

import {nodeMeta} from './meta'

const panel = (name: string, widgets = 0): DashboardNode => ({
    type: 'panel', name, width: 6, height: 4,
    widgets: Array.from({length: widgets}, (_, i) => ({id: `w${i}`, type: 'switch'}))
}) as DashboardNode
const group = (name: string, children: DashboardNode[]): DashboardNode => ({type: 'group', name, children})

describe('nodeMeta', () => {
    it('counts the widgets of a panel', () => {
        expect(nodeMeta(panel('a'))).toBe('No widgets')
        expect(nodeMeta(panel('a', 1))).toBe('1 widget')
        expect(nodeMeta(panel('a', 6))).toBe('6 widgets')
    })

    it('counts the panels and groups directly inside a group', () => {
        const inner = group('in', [panel('deep'), panel('deeper')])
        expect(nodeMeta(group('g', [panel('a'), panel('b'), panel('c'), inner]))).toBe('3 panels · 1 group')
        expect(nodeMeta(group('g', [panel('a')]))).toBe('1 panel')
        expect(nodeMeta(group('g', [inner, group('x', [])]))).toBe('2 groups')
    })

    it('tells an empty group', () => {
        expect(nodeMeta(group('g', []))).toBe('Empty group')
    })
})
