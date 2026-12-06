import {describe, expect, it} from 'vitest'
import type {RouteLocationNormalized} from 'vue-router'

import {isNewPage} from './page-key'

function at(name: string, path: string): RouteLocationNormalized {
    return {name, path} as RouteLocationNormalized
}

describe('isNewPage', () => {
    it('is true when the path changes', () => {
        expect(isNewPage(at('ports-port', '/ports/a/p2'), at('ports-port', '/ports/a/p1'), false)).toBe(true)
    })

    it('is false for a query-only change', () => {
        const route = at('ports-port-history', '/ports/a/p1/history')
        expect(isNewPage(route, route, false)).toBe(false)
    })

    it('is false when the app replaced the path', () => {
        expect(isNewPage(at('ports-port', '/ports/a/new'), at('ports-port', '/ports/a/old'), true)).toBe(false)
    })

    it('is false between dashboard panels', () => {
        expect(isNewPage(at('dashboard-path', '/dashboard/b'), at('dashboard', '/dashboard'), false)).toBe(false)
    })

    it('is true from the dashboard to another page', () => {
        expect(isNewPage(at('ports-device', '/ports/a'), at('dashboard', '/dashboard'), false)).toBe(true)
    })
})
