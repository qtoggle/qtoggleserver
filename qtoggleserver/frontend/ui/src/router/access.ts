import type {RouteLocationNormalized, RouteLocationRaw} from 'vue-router'

import {AccessLevel} from '@/api/access'

declare module 'vue-router' {
    interface RouteMeta {
        /** Pages without it need view-only access. */
        minLevel?: AccessLevel
        /** Reachable without logging in. */
        public?: boolean
        /** Shown after the display name in the page title, and in the navbar. */
        title?: string
    }
}

/** Accept only paths inside this app, so `?next=` can't send the user to another site. */
export function safeNextPath(next: unknown): string | null {
    if (typeof next !== 'string' || !next.startsWith('/') || next.startsWith('//') || next.includes('\\')) {
        return null
    }

    return next
}

export function requiredLevel(route: RouteLocationNormalized): AccessLevel {
    return route.meta.minLevel ?? AccessLevel.ViewOnly
}

/**
 * Where to go instead of `to`, or true to go there. A logged-in user below a page's level still reaches it and sees
 * a "not authorized" message, as in the old UI, so the URL stays as asked.
 */
export function checkAccess(to: RouteLocationNormalized, level: AccessLevel): true | RouteLocationRaw {
    if (to.name === 'login') {
        return level > AccessLevel.None ? safeNextPath(to.query.next) ?? {name: 'home'} : true
    }
    if (to.meta.public || level > AccessLevel.None) {
        return true
    }

    return {name: 'login', query: {next: to.fullPath}}
}
