import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {nextTick} from 'vue'

type Module = typeof import('./client-settings')

async function load(stored: Record<string, string> = {}): Promise<Module> {
    localStorage.clear()
    for (const [key, value] of Object.entries(stored)) {
        localStorage.setItem(key, value)
    }
    vi.resetModules()

    return import('./client-settings')
}

describe('client settings', () => {
    beforeEach(() => localStorage.clear())
    afterEach(() => {
        document.documentElement.style.fontSize = ''
        document.documentElement.classList.remove('effects-disabled')
    })

    it('uses the old defaults', async () => {
        const settings = await load()
        expect(settings.mobileScreenMode.value).toBe('auto')
        expect(settings.scalingFactor.value).toBe(1)
        expect(settings.effectsDisabled.value).toBe(false)
    })

    it('reads what the old UI stored', async () => {
        const settings = await load({
            'client-settings.mobile-screen-mode': '"always"',
            'client-settings.scaling-factor': '"1.25"',
            'client-settings.effects-disabled': 'true'
        })
        expect(settings.mobileScreenMode.value).toBe('always')
        expect(settings.scalingFactor.value).toBe(1.25)
        expect(settings.effectsDisabled.value).toBe(true)
    })

    it('stores values the way the old UI reads them', async () => {
        const settings = await load()
        settings.mobileScreenMode.value = 'never'
        settings.scalingFactor.value = 1.5
        await nextTick()
        expect(localStorage.getItem('client-settings.mobile-screen-mode')).toBe('"never"')
        expect(localStorage.getItem('client-settings.scaling-factor')).toBe('1.5')
    })

    it('tells small screens apart, following the mobile screen mode', async () => {
        const settings = await load()
        const matchMedia = vi.fn(() => ({matches: true}))
        vi.stubGlobal('matchMedia', matchMedia)
        expect(settings.isSmallScreen()).toBe(true)
        settings.mobileScreenMode.value = 'never'
        expect(settings.isSmallScreen()).toBe(false)
        matchMedia.mockReturnValue({matches: false})
        settings.mobileScreenMode.value = 'always'
        expect(settings.isSmallScreen()).toBe(true)
        settings.mobileScreenMode.value = 'auto'
        expect(settings.isSmallScreen()).toBe(false)
        vi.unstubAllGlobals()
    })

    it('applies scaling and effects to the page', async () => {
        const settings = await load()
        settings.applyClientSettings()
        settings.scalingFactor.value = 1.25
        settings.effectsDisabled.value = true
        await nextTick()
        expect(document.documentElement.style.fontSize).toBe('125%')
        expect(document.documentElement.classList.contains('effects-disabled')).toBe(true)

        settings.scalingFactor.value = 1
        await nextTick()
        expect(document.documentElement.style.fontSize).toBe('')
    })
})
