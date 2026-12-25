import {afterEach, describe, expect, it, vi} from 'vitest'

import {AccessLevel} from '@/api/access'

async function loadSections(slavesEnabled: boolean): Promise<typeof import('./sections')> {
    vi.resetModules()
    vi.doMock('@/config', async (importOriginal) => {
        const original = await importOriginal<typeof import('@/config')>()
        return {...original, config: {...original.config, slaves_enabled: slavesEnabled}}
    })

    return import('./sections')
}

describe('SECTIONS', () => {
    afterEach(() => {
        vi.doUnmock('@/config')
    })

    it('lists the sections in the old order, all but the dashboard admin-only', async () => {
        const {SECTIONS} = await loadSections(true)
        expect(SECTIONS.map(s => s.name)).toEqual(['home', 'ports', 'devices', 'peripherals', 'handlers', 'settings'])
        expect(SECTIONS.filter(s => s.minLevel === AccessLevel.Admin)).toHaveLength(5)
    })

    it('leaves out Devices without slaves', async () => {
        const {SECTIONS} = await loadSections(false)
        expect(SECTIONS.map(s => s.name)).toEqual(['home', 'ports', 'peripherals', 'handlers', 'settings'])
    })
})

describe('sectionOfRoute', () => {
    it.each([
        ['home', 'home'], ['dashboard', 'home'], ['dashboard-path', 'home'],
        ['ports', 'ports'], ['ports-device', 'ports'], ['ports-port', 'ports'], ['ports-port-history', 'ports'],
        ['devices', 'devices'], ['devices-discover', 'devices'], ['devices-device', 'devices'],
        ['peripherals', 'peripherals'], ['peripherals-peripheral', 'peripherals'],
        ['handlers', 'handlers'], ['handlers-add', 'handlers'], ['handlers-handler', 'handlers'],
        ['settings', 'settings']
    ])('puts route %s in %s', async (route, section) => {
        const {sectionOfRoute} = await loadSections(true)
        expect(sectionOfRoute(route)).toBe(section)
    })

    it('has no section for a missing route name', async () => {
        const {sectionOfRoute} = await loadSections(true)
        expect(sectionOfRoute(undefined)).toBeNull()
    })
})
