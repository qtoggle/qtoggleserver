import {describe, expect, it} from 'vitest'
import type {RouteLocationNormalized} from 'vue-router'

import {AccessLevel} from '@/api/access'

import {checkAccess, requiredLevel, safeNextPath} from './access'

function route(name: string, extra: Partial<RouteLocationNormalized> = {}): RouteLocationNormalized {
    return {name, fullPath: `/${name}`, path: `/${name}`, query: {}, meta: {}, params: {}, hash: '', matched: [],
        redirectedFrom: undefined, ...extra} as RouteLocationNormalized
}

describe('safeNextPath', () => {
    it.each([
        ['/ports/~a', '/ports/~a'],
        ['//evil.example', null],
        ['/\\evil.example', null],
        ['https://evil.example', null],
        [['/a', '/b'], null],
        [undefined, null]
    ])('%o -> %o', (next, expected) => {
        expect(safeNextPath(next)).toBe(expected)
    })
})

describe('checkAccess', () => {
    it('sends logged-out users to login, remembering the page', () => {
        expect(checkAccess(route('home', {fullPath: '/x?y=1'}), AccessLevel.None))
            .toEqual({name: 'login', query: {next: '/x?y=1'}})
    })

    it('lets logged-in users through, even below the page level', () => {
        const adminPage = route('settings', {meta: {minLevel: AccessLevel.Admin}})
        expect(checkAccess(adminPage, AccessLevel.ViewOnly)).toBe(true)
        expect(requiredLevel(adminPage)).toBe(AccessLevel.Admin)
        expect(requiredLevel(route('home'))).toBe(AccessLevel.ViewOnly)
    })

    it('lets anyone reach public pages', () => {
        expect(checkAccess(route('about', {meta: {public: true}}), AccessLevel.None)).toBe(true)
    })

    it('sends logged-in users away from login, to the next page if it is safe', () => {
        expect(checkAccess(route('login'), AccessLevel.None)).toBe(true)
        expect(checkAccess(route('login', {query: {next: '/ports'}}), AccessLevel.Admin)).toBe('/ports')
        expect(checkAccess(route('login', {query: {next: '//evil'}}), AccessLevel.Admin)).toEqual({name: 'home'})
    })
})
