import {describe, expect, it} from 'vitest'
import {createApp, nextTick, ref} from 'vue'

import {currentPageTitle, usePageTitle, windowTitle} from './page-title'

describe('windowTitle', () => {
    it('puts the page after the app name', () => {
        expect(windowTitle('Hub', 'Living room')).toBe('Hub - Living room')
    })

    it('shows just the app name without a page', () => {
        expect(windowTitle('Hub', null)).toBe('Hub')
        expect(windowTitle('Hub', '')).toBe('Hub')
    })
})

describe('usePageTitle', () => {
    it('follows the title and clears it when the component goes', async () => {
        const text = ref<string | null>('Port 1')
        const app = createApp({setup() {
            usePageTitle(() => text.value)
            return () => null
        }})
        app.mount(document.createElement('div'))
        expect(currentPageTitle()).toBe('Port 1')

        text.value = 'Port 2'
        await nextTick()
        expect(currentPageTitle()).toBe('Port 2')

        app.unmount()
        expect(currentPageTitle()).toBeNull()
    })
})
