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
        expect(SECTIONS.map(s => s.name)).toEqual(['home', 'ports', 'devices', 'peripherals', 'settings'])
        expect(SECTIONS.filter(s => s.minLevel === AccessLevel.Admin)).toHaveLength(4)
    })

    it('leaves out Devices without slaves', async () => {
        const {SECTIONS} = await loadSections(false)
        expect(SECTIONS.map(s => s.name)).toEqual(['home', 'ports', 'peripherals', 'settings'])
    })
})
