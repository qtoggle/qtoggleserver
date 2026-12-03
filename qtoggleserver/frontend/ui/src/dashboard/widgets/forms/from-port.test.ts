import {describe, expect, it} from 'vitest'

import type {Port} from '@/api/types'

import {analogFromPort, historyChartFromPort, incDecFromPort, textIndicatorFromPort} from './from-port'

const bare = {id: 'p', type: 'number'} as Port
const full = {...bare, unit: 'V', min: 1, max: 5} as Port

describe('fromPort', () => {
    it('fills analog widgets with the old defaults', () => {
        expect(analogFromPort(full)).toEqual({unit: 'V', min: 1, max: 5})
        expect(analogFromPort(bare)).toEqual({unit: '', min: 0, max: 100})
    })

    it('fills only min and max for increase/decrease buttons', () => {
        expect(incDecFromPort(full)).toEqual({min: 1, max: 5})
        expect(incDecFromPort(bare)).toEqual({min: 0, max: 100})
    })

    it('fills the unit of a text indicator', () => {
        expect(textIndicatorFromPort(full)).toEqual({unit: 'V'})
        expect(textIndicatorFromPort(bare)).toEqual({unit: ''})
    })

    it('leaves chart limits empty when the port has none', () => {
        expect(historyChartFromPort(full)).toEqual({unit: 'V', min: 1, max: 5})
        expect(historyChartFromPort(bare)).toEqual({unit: '', min: null, max: null})
    })
})
