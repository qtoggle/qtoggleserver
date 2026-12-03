import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'

import {
    CACHE_KEY, configChoices, loadConfigsFor, loadProvisioningConfigs, parseCached, parseConfigs, PROVISIONING_URL,
    provisioningConfigs, resetProvisioningConfigs
} from './provisioning'

const CONFIGS = [
    {name: 'esp8266/relay', display_name: 'Relay'},
    {name: 'esp8266/dimmer', display_name: 'Dimmer'},
    {name: 'esp8266/hidden'},
    {name: 'esp32/relay', display_name: 'Relay 32'}
]

describe('configChoices', () => {
    it('keeps the configs of the device family, named without the family', () => {
        expect(configChoices('qtoggle/esp8266', CONFIGS)).toEqual([
            {display_name: 'Relay', value: 'relay'},
            {display_name: 'Dimmer', value: 'dimmer'}
        ])
    })

    it('leaves out configs without a display name', () => {
        expect(configChoices('qtoggle/esp8266', CONFIGS).map(c => c.value)).not.toContain('hidden')
    })

    it('offers nothing for other vendors', () => {
        expect(configChoices('acme/esp8266', CONFIGS)).toEqual([])
        expect(configChoices(undefined, CONFIGS)).toEqual([])
    })

    it('does not mix up families that share a prefix', () => {
        expect(configChoices('qtoggle/esp', CONFIGS)).toEqual([])
    })
})

describe('parseConfigs', () => {
    it('turns the keyed object into a list', () => {
        expect(parseConfigs({'a/b': {display_name: 'B'}, 'a/c': {}})).toEqual([
            {name: 'a/b', display_name: 'B'}, {name: 'a/c', display_name: null}
        ])
    })

    it('ignores anything else', () => {
        expect(parseConfigs(null)).toEqual([])
        expect(parseConfigs([1, 2])).toEqual([])
        expect(parseConfigs({'a/b': 5})).toEqual([])
    })
})

describe('parseCached', () => {
    it('reads the list the old UI stored', () => {
        expect(parseCached([{name: 'a/b', display_name: 'B'}, 5, {display_name: 'x'}]))
            .toEqual([{name: 'a/b', display_name: 'B'}])
        expect(parseCached({})).toEqual([])
    })
})

describe('loadProvisioningConfigs', () => {
    beforeEach(() => {
        resetProvisioningConfigs()
        localStorage.clear()
        vi.spyOn(console, 'warn').mockImplementation(() => {})
    })

    afterEach(() => {
        vi.restoreAllMocks()
    })

    it('fetches without credentials, keeps and caches the result', async () => {
        const fetchMock = vi.fn().mockResolvedValue({ok: true, json: async () => ({'a/b': {display_name: 'B'}})})
        vi.stubGlobal('fetch', fetchMock)
        await loadProvisioningConfigs()

        expect(fetchMock).toHaveBeenCalledOnce()
        expect(fetchMock.mock.calls[0]![0]).toBe(PROVISIONING_URL)
        expect(fetchMock.mock.calls[0]![1]).toMatchObject({credentials: 'omit'})
        expect(provisioningConfigs.value).toEqual([{name: 'a/b', display_name: 'B'}])
        expect(JSON.parse(localStorage.getItem(CACHE_KEY)!)).toEqual([{name: 'a/b', display_name: 'B'}])
    })

    it('fetches only once', async () => {
        const fetchMock = vi.fn().mockResolvedValue({ok: true, json: async () => ({})})
        vi.stubGlobal('fetch', fetchMock)
        await Promise.all([loadProvisioningConfigs(), loadProvisioningConfigs()])
        await loadProvisioningConfigs()
        expect(fetchMock).toHaveBeenCalledOnce()
    })

    it('keeps the cached configs when the fetch fails', async () => {
        localStorage.setItem(CACHE_KEY, JSON.stringify([{name: 'a/b', display_name: 'Cached'}]))
        vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')))
        await loadProvisioningConfigs()
        expect(provisioningConfigs.value).toEqual([{name: 'a/b', display_name: 'Cached'}])
    })

    it('stays empty, without throwing, when the fetch fails and nothing is cached', async () => {
        vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ok: false, status: 500}))
        await expect(loadProvisioningConfigs()).resolves.toBeUndefined()
        expect(provisioningConfigs.value).toEqual([])
    })

    it('ignores a broken cache', async () => {
        localStorage.setItem(CACHE_KEY, '{not json')
        vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')))
        await loadProvisioningConfigs()
        expect(provisioningConfigs.value).toEqual([])
    })
})

describe('loadConfigsFor', () => {
    beforeEach(() => {
        resetProvisioningConfigs()
    })

    it('does not fetch for vendors without configs', () => {
        const fetchMock = vi.fn()
        vi.stubGlobal('fetch', fetchMock)
        loadConfigsFor('acme/thing')
        loadConfigsFor(undefined)
        expect(fetchMock).not.toHaveBeenCalled()
    })
})
