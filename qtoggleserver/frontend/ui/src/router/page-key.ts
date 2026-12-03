import {onScopeDispose, ref, type Ref} from 'vue'
import type {RouteLocationNormalized, Router} from 'vue-router'

const DASHBOARD_ROUTES = ['dashboard', 'dashboard-path']

/** Tells whether the user went to another page, as opposed to a query change or a path the app rewrote itself. */
export function isNewPage(to: RouteLocationNormalized, from: RouteLocationNormalized, replaced: boolean): boolean {
    if (replaced || to.path === from.path) {
        return false
    }
    // The dashboard handles panel changes itself, so it stays mounted across them.
    return !(DASHBOARD_ROUTES.includes(String(to.name)) && DASHBOARD_ROUTES.includes(String(from.name)))
}

/**
 * Returns a key that changes whenever a new page opens, so the page remounts and fades in. Replaced routes (such as
 * the new address after a rename) keep the key, so the page stays mounted.
 */
export function usePageKey(router: Router): Ref<number> {
    const key = ref(0)
    const stop = router.afterEach((to, from) => {
        // The history entry is already written when this runs.
        if (isNewPage(to, from, Boolean((history.state as {replaced?: boolean} | null)?.replaced))) {
            key.value++
        }
    })
    onScopeDispose(stop)
    return key
}
