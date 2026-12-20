import {afterEach, describe, expect, it, vi} from 'vitest'
import {createApp, nextTick, ref} from 'vue'
import type {Router} from 'vue-router'

import {
    crumbStatus, currentPageCrumbs, currentPageTitle, goUp, parentCrumb, usePageCrumbs, type PageCrumb
} from './page-crumbs'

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

    it('shows the older crumbs again when the newer ones go', () => {
        const page = mount(() => [{label: 'Page'}])
        const list = mount(() => [{label: 'Page'}, {label: 'Group'}])
        expect(currentPageCrumbs()?.at(-1)?.label).toBe('Group')
        list.unmount()
        expect(currentPageCrumbs()?.at(-1)?.label).toBe('Page')
        page.unmount()
    })

    it('leaves the bar to the route when a page has none', () => {
        const app = mount(() => null)
        expect(currentPageCrumbs()).toBeNull()
        app.unmount()
    })
})

describe('currentPageTitle', () => {
    it('is the last crumb\'s title, or its label', () => {
        const app = mount(() => [{label: 'relay1', to: '/r1'}, {label: 'History', title: 'relay1 History'}])
        expect(currentPageTitle()).toBe('relay1 History')
        app.unmount()
        const other = mount(() => [{label: 'Ports', to: '/ports'}, {label: 'relay1'}])
        expect(currentPageTitle()).toBe('relay1')
        other.unmount()
        expect(currentPageTitle()).toBeNull()
    })
})

describe('crumbStatus', () => {
    it('is the status of the closest crumb that has one', () => {
        expect(crumbStatus([{label: 'relay1', status: 'online'}, {label: 'History'}])).toBe('online')
        expect(crumbStatus([{label: 'hub', status: 'offline'}, {label: 'relay1', status: 'online'}])).toBe('online')
        expect(crumbStatus([{label: 'Ports'}])).toBeUndefined()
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
        resolve: (to: string) => {
            const url = new URL(to, 'http://x')
            return {path: url.pathname, query: Object.fromEntries(url.searchParams)}
        }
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

    it('tells port groups apart', () => {
        history.replaceState({back: '/ports/hub?group=hub.alarm.area1'}, '')
        goUp(router as unknown as Router, '/ports/hub?group=hub.alarm')
        expect(router.push).toHaveBeenCalledWith('/ports/hub?group=hub.alarm')
        history.replaceState({back: '/ports/hub?group=hub.alarm'}, '')
        goUp(router as unknown as Router, '/ports/hub?group=hub.alarm')
        expect(router.back).toHaveBeenCalled()
    })

    it('opens the parent otherwise', () => {
        history.replaceState({back: '/dashboard'}, '')
        goUp(router as unknown as Router, '/ports/hub')
        expect(router.push).toHaveBeenCalledWith('/ports/hub')
        expect(router.back).not.toHaveBeenCalled()
    })
})
