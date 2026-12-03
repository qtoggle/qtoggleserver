import {describe, expect, it} from 'vitest'

import {
    batteryTone, clampPercent, temperatureDot, temperatureText, usageTone, wifiLevel, wifiText
} from './stats'

describe('thresholds', () => {
    it('turns usage amber above 75 and red above 90', () => {
        expect([75, 76, 90, 91].map(usageTone)).toEqual(['primary', 'warning', 'warning', 'error'])
    })

    it('turns the battery amber below 25 and red below 10', () => {
        expect([25, 24, 10, 9].map(batteryTone)).toEqual(['primary', 'warning', 'warning', 'error'])
    })

    it('colours the temperature dot', () => {
        expect([30, 45, 60, 75].map(temperatureDot)).toEqual(['info', 'success', 'warning', 'error'])
    })

    it('maps dBm and levels to a level', () => {
        expect([-50, -65, -75, -90].map(wifiLevel)).toEqual([3, 2, 1, 0])
        expect([0, 1.4, 3, 9].map(wifiLevel)).toEqual([0, 1, 3, 3])
    })
})

describe('texts', () => {
    it('clamps a percentage', () => {
        expect([-5, 40, 130].map(clampPercent)).toEqual([0, 40, 100])
    })

    it('rounds the temperature to one decimal', () => {
        expect(temperatureText(61.234)).toBe('61.2')
    })

    it('names the Wi-Fi level, with dBm when given', () => {
        expect(wifiText(2)).toBe('good')
        expect(wifiText(-65)).toBe('good (-65 dBm)')
    })
})
