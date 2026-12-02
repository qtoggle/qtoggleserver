import {describe, expect, it} from 'vitest'

import type {Port} from '@/api/types'

import {
    arcPath, pieArcs, pieChartConfig, pieChartDisabled, pieChartValid, pieSlices, pieTotalText, sliceLabel
} from './pie-chart'

function makePorts(values: Record<string, number | null>, extra: Partial<Port> = {}): (id: string) => Port | null {
    return id => id in values
        ? {id, type: 'number', enabled: true, online: true, value: values[id], ...extra} as Port
        : null
}

describe('pieChartConfig', () => {
    it('uses the old defaults', () => {
        expect(pieChartConfig(undefined)).toEqual({
            max: 100, unit: '', multiplier: 1, decimals: 0, showTotal: true, showLegend: true,
            portIds: [], labels: [], colors: []
        })
    })

    it('reads stored values and limits the ports to 20', () => {
        const ids = Array.from({length: 25}, (_, i) => `p${i}`)
        const config = pieChartConfig({max: 50, unit: 'W', showTotal: false, portIds: ids, labels: ['a', 1]})
        expect(config.max).toBe(50)
        expect(config.showTotal).toBe(false)
        expect(config.portIds).toHaveLength(20)
        expect(config.labels).toEqual(['a', ''])
    })
})

describe('pieChartValid', () => {
    it('needs at least one port', () => {
        expect(pieChartValid(pieChartConfig({}), makePorts({}))).toBe(false)
    })

    it('needs every port to exist, be enabled, online and numeric', () => {
        const config = pieChartConfig({portIds: ['a', 'b']})
        expect(pieChartValid(config, makePorts({a: 1, b: 2}))).toBe(true)
        expect(pieChartValid(config, makePorts({a: 1}))).toBe(false)
        expect(pieChartValid(config, makePorts({a: 1, b: 2}, {enabled: false}))).toBe(false)
        expect(pieChartValid(config, makePorts({a: 1, b: 2}, {online: false}))).toBe(false)
        expect(pieChartValid(config, makePorts({a: 1, b: 2}, {type: 'boolean'}))).toBe(false)
    })
})

describe('pieSlices with one port', () => {
    it('shows the value against max with a faded remainder', () => {
        const config = pieChartConfig({portIds: ['a'], max: 200, colors: ['@red-color'], labels: ['A']})
        expect(pieSlices(config, makePorts({a: 50}))).toEqual([
            {label: 'A', value: 50, color: '@red-color', faded: false},
            {label: 'Remaining', value: 150, color: '@red-color', faded: true}
        ])
    })

    it('applies the multiplier and clamps to [0, max]', () => {
        const config = pieChartConfig({portIds: ['a'], multiplier: 2})
        expect(pieSlices(config, makePorts({a: 30})).map(s => s.value)).toEqual([60, 40])
        expect(pieSlices(config, makePorts({a: 80})).map(s => s.value)).toEqual([100, 0])
        expect(pieSlices(config, makePorts({a: -5})).map(s => s.value)).toEqual([0, 100])
    })

    it('rounds to the decimals', () => {
        const config = pieChartConfig({portIds: ['a'], decimals: 1})
        expect(pieSlices(config, makePorts({a: 33.33})).map(s => s.value)).toEqual([33.3, 66.7])
    })

    it('treats null as 0 and dims the chart', () => {
        const config = pieChartConfig({portIds: ['a']})
        expect(pieSlices(config, makePorts({a: null})).map(s => s.value)).toEqual([0, 100])
        expect(pieChartDisabled(config, makePorts({a: null}))).toBe(true)
        expect(pieChartDisabled(config, makePorts({a: 5}))).toBe(false)
        expect(pieChartDisabled(pieChartConfig({portIds: ['a', 'b']}), makePorts({a: null, b: null}))).toBe(false)
    })
})

describe('pieSlices with several ports', () => {
    it('gives one slice per port, ignores max and counts null as 0', () => {
        const config = pieChartConfig({portIds: ['a', 'b', 'c'], max: 10, multiplier: 2, colors: ['@red-color']})
        const slices = pieSlices(config, makePorts({a: 30, b: null, c: 5}))
        expect(slices.map(s => s.value)).toEqual([60, 0, 10])
        expect(slices.map(s => s.color)).toEqual(['@red-color', '', ''])
        expect(slices.some(s => s.faded)).toBe(false)
    })
})

describe('sliceLabel', () => {
    it('falls back to the display name, then the id', () => {
        const config = pieChartConfig({portIds: ['a', 'b'], labels: ['Mine', '']})
        const port = {id: 'b', display_name: 'Nice'} as Port
        expect(sliceLabel(config, 0, port)).toBe('Mine')
        expect(sliceLabel(config, 1, port)).toBe('Nice')
        expect(sliceLabel(config, 1, {id: 'b'} as Port)).toBe('b')
        expect(sliceLabel(config, 1, null)).toBe('b')
    })
})

describe('pieTotalText', () => {
    it('shows the single value or the sum, with decimals and unit', () => {
        const one = pieChartConfig({portIds: ['a'], unit: '%', decimals: 1})
        expect(pieTotalText(one, pieSlices(one, makePorts({a: 42})))).toBe('42.0%')

        const many = pieChartConfig({portIds: ['a', 'b'], unit: 'W', decimals: 2})
        expect(pieTotalText(many, pieSlices(many, makePorts({a: 1.5, b: 2})))).toBe('3.50W')
    })

    it('is hidden when showTotal is off', () => {
        const config = pieChartConfig({portIds: ['a'], showTotal: false})
        expect(pieTotalText(config, pieSlices(config, makePorts({a: 1})))).toBeNull()
    })
})

describe('arcs', () => {
    it('starts at the top and goes clockwise', () => {
        expect(arcPath(0, 0.25, 10, 5)).toBe(
            'M 0.000 -10.000 A 10 10 0 0 1 10.000 -0.000 L 5.000 -0.000 A 5 5 0 0 0 0.000 -5.000 Z'
        )
    })

    it('flags large arcs', () => {
        expect(arcPath(0, 0.75, 10, 5)).toContain('A 10 10 0 1 1')
    })

    it('keeps a full turn drawable', () => {
        const path = arcPath(0, 1, 10, 5)
        expect(path).not.toContain('NaN')
        expect(path.startsWith('M 0.000 -10.000')).toBe(true)
        expect(path).not.toContain('10.000 -10.000 Z')
    })

    it('skips empty slices and sizes the rest by share', () => {
        const slices = [
            {label: 'a', value: 1, color: '', faded: false},
            {label: 'b', value: 0, color: '', faded: false},
            {label: 'c', value: 3, color: '', faded: false}
        ]
        const arcs = pieArcs(slices, 10, 5)
        expect(arcs.map(a => a.slice.label)).toEqual(['a', 'c'])
        expect(arcs[0]!.path).toBe(arcPath(0, 0.25, 10, 5))
        expect(arcs[1]!.path).toBe(arcPath(0.25, 1, 10, 5))
    })

    it('draws nothing when all values are 0', () => {
        expect(pieArcs([{label: 'a', value: 0, color: '', faded: false}], 10, 5)).toEqual([])
    })
})
