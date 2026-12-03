import {describe, expect, it} from 'vitest'

import {batteryIcon, batteryTone, deviceStats, isStatAttr, temperatureDot, usageTone, wifiLevel} from './stats'

describe('deviceStats', () => {
    it('shows only the attributes the device reports', () => {
        expect(deviceStats({name: 'x'})).toEqual([])
        expect(deviceStats({cpu_usage: null, mem_usage: 'a'})).toEqual([])
        const tiles = deviceStats({mem_usage: 40, cpu_usage: 12})
        expect(tiles.map(t => t.attr)).toEqual(['cpu_usage', 'mem_usage'])
        expect(tiles[0]).toMatchObject({text: '12', unit: '%', percent: 12, tone: 'primary', icon: 'i-bi-cpu'})
    })

    it('clamps the meter but keeps the figure', () => {
        expect(deviceStats({cpu_usage: 130})[0]).toMatchObject({text: '130', percent: 100, tone: 'error'})
    })

    it('rounds the temperature to one decimal and adds a dot', () => {
        expect(deviceStats({temperature: 61.234})[0]).toMatchObject({text: '61.2', unit: '°C', dot: 'warning'})
    })

    it('takes a Wi-Fi level', () => {
        expect(deviceStats({wifi_signal_strength: 2})[0]).toMatchObject({
            text: 'good', bars: 3, icon: 'i-bi-wifi-2', tone: 'primary'
        })
        expect(deviceStats({wifi_signal_strength: 0})[0]).toMatchObject({bars: 1, tone: 'error'})
        expect(deviceStats({wifi_signal_strength: 0})[0]!.dbm).toBeUndefined()
    })

    it('takes a Wi-Fi signal in dBm', () => {
        expect(deviceStats({wifi_signal_strength: -65})[0]).toMatchObject({bars: 3, dbm: -65, text: 'good'})
    })

    it('knows which attributes are tiles', () => {
        expect(isStatAttr('cpu_usage')).toBe(true)
        expect(isStatAttr('low_battery')).toBe(false)
    })
})

describe('thresholds', () => {
    it('turns usage amber above 75 and red above 90', () => {
        expect([75, 76, 90, 91].map(usageTone)).toEqual(['primary', 'warning', 'warning', 'error'])
    })

    it('turns the battery amber below 25 and red below 10', () => {
        expect([25, 24, 10, 9].map(batteryTone)).toEqual(['primary', 'warning', 'warning', 'error'])
    })

    it('picks the battery icon by level', () => {
        expect([5, 30, 80].map(batteryIcon)).toEqual(['i-bi-battery', 'i-bi-battery-half', 'i-bi-battery-full'])
    })

    it('colours the temperature dot', () => {
        expect([30, 45, 60, 75].map(temperatureDot)).toEqual(['info', 'success', 'warning', 'error'])
    })

    it('maps dBm and levels to a level', () => {
        expect([-50, -65, -75, -90].map(wifiLevel)).toEqual([3, 2, 1, 0])
        expect([0, 1.4, 3, 9].map(wifiLevel)).toEqual([0, 1, 3, 3])
    })
})
