// Pages scroll inside the dashboard panel's body, not the window, so the router can't restore their scroll itself.
import type {RouteLocationNormalized, Router} from 'vue-router'

/** The class on the element that pages scroll in. */
export const SCROLL_CLASS = 'app-scroll'

/** The scroll offset of each history entry, by its position in the history. */
const offsets = new Map<number, number>()
// While a page is swapped, its scroll changes on its own and must not be saved.
let navigating = false

function scroller(): HTMLElement | null {
    return document.querySelector(`.${SCROLL_CLASS}`)
}

function position(): number | undefined {
    return (history.state as {position?: number} | null)?.position
}

/** Save the offset as the user scrolls, so it is known when the history entry is left by Back or Forward. */
export function trackScroll(router: Router): void {
    document.addEventListener('scroll', (event) => {
        const pos = position()
        if (!navigating && pos != null && event.target === scroller()) {
            offsets.set(pos, (event.target as HTMLElement).scrollTop)
        }
    }, {capture: true, passive: true})
    router.beforeEach(() => {
        navigating = true
    })
    router.afterEach((_to, _from, failure) => {
        if (failure) {
            navigating = false
        }
    })
}

/**
 * The router's `scrollBehavior`. Back and Forward bring back the entry's offset; a new page starts at the top.
 * The router passes a saved position only for Back and Forward.
 */
export function restoreScroll(
    to: RouteLocationNormalized, from: RouteLocationNormalized, saved: unknown
): false {
    // After the new page has rendered.
    requestAnimationFrame(() => {
        const element = scroller()
        // A change of query only keeps the page, and its scroll.
        if (element && to.path !== from.path) {
            element.scrollTop = saved ? offsets.get(position() ?? -1) ?? 0 : 0
        }
        navigating = false
    })
    return false
}
