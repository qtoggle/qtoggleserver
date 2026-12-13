import {onBeforeUnmount, ref, watchEffect} from 'vue'
import type {Router} from 'vue-router'

import type {DeviceStatus} from '@/ports/devices'
import type {PortStatus} from '@/ports/ports'

/** One step of the path shown in the top bar. The last one is the current page. */
export interface PageCrumb {
    label: string
    /** The page's name on its own, in the window title and the small-screen bar. The label by default. */
    title?: string
    to?: string
    icon?: string
    /** The status of the thing the crumb names, shown as a dot before it. */
    status?: DeviceStatus | PortStatus
    testid?: string
}

const pageCrumbs = ref<{owner: symbol, crumbs: PageCrumb[]} | null>(null)

/** The path a page set for itself, if any. Without one the bar shows the route's title. */
export function currentPageCrumbs(): PageCrumb[] | null {
    return pageCrumbs.value?.crumbs ?? null
}

/** The current page's name, from its last crumb. */
export function currentPageTitle(): string | null {
    const last = pageCrumbs.value?.crumbs.at(-1)
    return last ? last.title ?? last.label : null
}

/** Show the page's path in the top bar while the calling component lives. */
export function usePageCrumbs(crumbs: () => PageCrumb[] | null): void {
    const owner = Symbol('page-crumbs')
    watchEffect(() => {
        const items = crumbs()
        if (items?.length) {
            pageCrumbs.value = {owner, crumbs: items}
        }
        else if (pageCrumbs.value?.owner === owner) {
            pageCrumbs.value = null
        }
    })
    onBeforeUnmount(() => {
        if (pageCrumbs.value?.owner === owner) {
            pageCrumbs.value = null
        }
    })
}

/** The status shown with the page's name: that of the closest crumb that has one, such as the port of its history. */
export function crumbStatus(crumbs: PageCrumb[]): PageCrumb['status'] {
    return crumbs.slice().reverse().find(crumb => crumb.status)?.status
}

/** The crumb that Up goes to: the closest one before the current page that links somewhere. */
export function parentCrumb(crumbs: PageCrumb[]): PageCrumb | null {
    return crumbs.slice(0, -1).reverse().find(crumb => crumb.to) ?? null
}

/** Go up to `to`. When the user came from there, go back instead, so history doesn't pile up. */
export function goUp(router: Router, to: string): void {
    const back = (history.state as {back?: string | null} | null)?.back
    if (back && router.resolve(back).path === router.resolve(to).path) {
        router.back()
    }
    else {
        void router.push(to)
    }
}
