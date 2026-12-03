import {onBeforeUnmount, ref, watchEffect} from 'vue'

const pageTitle = ref<{owner: symbol, title: string} | null>(null)

/** The browser window's title: the app name, then the page, as the old UI showed it. */
export function windowTitle(appName: string, page: string | null | undefined): string {
    return page ? `${appName} - ${page}` : appName
}

/** The title a page set for itself, if any; it beats the one from the route. */
export function currentPageTitle(): string | null {
    return pageTitle.value?.title ?? null
}

/** Show the page's own name, such as a port's, in the window title while the calling component lives. */
export function usePageTitle(title: () => string | null | undefined): void {
    const owner = Symbol('page-title')
    watchEffect(() => {
        const text = title()
        if (text) {
            pageTitle.value = {owner, title: text}
        }
        else if (pageTitle.value?.owner === owner) {
            pageTitle.value = null
        }
    })
    onBeforeUnmount(() => {
        if (pageTitle.value?.owner === owner) {
            pageTitle.value = null
        }
    })
}
