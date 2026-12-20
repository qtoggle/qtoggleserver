// Pages scroll inside the dashboard panel's body, not the window, so the router can't restore their scroll itself.
import type {RouteLocationNormalized, Router} from 'vue-router'

/** The class on the element that pages scroll in. */
export const SCROLL_CLASS = 'app-scroll'

/** The scroll offset of each history entry, by its position in the history. */
const offsets = new Map<number, number>()
// While a page is swapped, its scroll changes on its own and must not be saved.
let navigating = false
// The restore still running, if any. A newer one or the user's own scrolling replaces or clears it.
let restoring: object | null = null
/** How long Back and Forward keep trying to reach the saved offset, while the page is still too short for it. */
export const RESTORE_TIMEOUT = 1000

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
        restoring = null
    })
    router.afterEach((_to, _from, failure) => {
        if (failure) {
            navigating = false
        }
    })
    // The user's own scrolling wins over a restore that is still running.
    for (const type of ['wheel', 'touchstart', 'keydown']) {
        document.addEventListener(type, () => {
            if (restoring) {
                restoring = null
                navigating = false
            }
        }, {capture: true, passive: true})
    }
}

/**
 * The router's `scrollBehavior`. Back and Forward bring back the entry's offset; a new page starts at the top.
 * The router passes a saved position only for Back and Forward.
 */
export function restoreScroll(
    to: RouteLocationNormalized, from: RouteLocationNormalized, saved: unknown
): false {
    const token = {}
    restoring = token
    const start = performance.now()
    function step(): void {
        if (restoring !== token) {
            return
        }
        const element = scroller()
        // A change of query only keeps the page, and its scroll; opening a port group counts as a new page.
        if (element && (to.path !== from.path || to.query.group !== from.query.group)) {
            const offset = saved ? offsets.get(position() ?? -1) ?? 0 : 0
            element.scrollTop = offset
            // The page may fill in over a few frames, and until then the browser caps the offset.
            if (element.scrollTop < offset - 1 && performance.now() - start < RESTORE_TIMEOUT) {
                requestAnimationFrame(step)
                return
            }
        }
        restoring = null
        navigating = false
    }
    // After the new page has rendered.
    requestAnimationFrame(step)
    return false
}
