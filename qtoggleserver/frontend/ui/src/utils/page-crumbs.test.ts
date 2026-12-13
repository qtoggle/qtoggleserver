import {afterEach, describe, expect, it, vi} from 'vitest'
import {createApp, nextTick, ref} from 'vue'
import type {Router} from 'vue-router'

import {currentPageCrumbs, goUp, parentCrumb, usePageCrumbs, type PageCrumb} from './page-crumbs'

function mount(crumbs: () => PageCrumb[] | null) {
    const app = createApp({setup() {
        usePageCrumbs(crumbs)
        return () => null
    }})
    app.mount(document.createElement('div'))
    return app
}

describe('usePageCrumbs', () => {
    it('follows the crumbs and clears them when the component goes', async () => {
        const label = ref('relay1')
        const app = mount(() => [{label: 'Ports', to: '/ports'}, {label: label.value}])
        expect(currentPageCrumbs()?.at(-1)?.label).toBe('relay1')

        label.value = 'relay2'
        await nextTick()
        expect(currentPageCrumbs()?.at(-1)?.label).toBe('relay2')

        app.unmount()
        expect(currentPageCrumbs()).toBeNull()
    })

    it('keeps the new page\'s crumbs when the old page goes after it came', () => {
        const old = mount(() => [{label: 'Old'}])
        const next = mount(() => [{label: 'New'}])
        old.unmount()
        expect(currentPageCrumbs()?.[0]?.label).toBe('New')
        next.unmount()
    })

    it('leaves the bar to the route when a page has none', () => {
        const app = mount(() => null)
        expect(currentPageCrumbs()).toBeNull()
        app.unmount()
    })
})

describe('parentCrumb', () => {
    it('is the closest crumb before the current one that links somewhere', () => {
        const crumbs = [{label: 'Ports', to: '/ports'}, {label: 'Device'}, {label: 'relay1'}]
        expect(parentCrumb(crumbs)?.label).toBe('Ports')
    })

    it('is null at the top', () => {
        expect(parentCrumb([{label: 'Ports', to: '/ports'}])).toBeNull()
    })
})

describe('goUp', () => {
    const router = {
        back: vi.fn(),
        push: vi.fn(),
        resolve: (to: string) => ({path: to.split('?')[0]})
    }

    afterEach(() => {
        vi.clearAllMocks()
        history.replaceState(null, '')
    })

    it('goes back when the user came from the parent', () => {
        history.replaceState({back: '/ports/hub?search=temp'}, '')
        goUp(router as unknown as Router, '/ports/hub')
        expect(router.back).toHaveBeenCalled()
        expect(router.push).not.toHaveBeenCalled()
    })

    it('opens the parent otherwise', () => {
        history.replaceState({back: '/dashboard'}, '')
        goUp(router as unknown as Router, '/ports/hub')
        expect(router.push).toHaveBeenCalledWith('/ports/hub')
        expect(router.back).not.toHaveBeenCalled()
    })
})
