// Service worker and install support. Browsers only allow service workers on HTTPS or localhost; elsewhere the
// worker part does nothing.
import {ref} from 'vue'

interface InstallPromptEvent extends Event {
    prompt(): Promise<void>
}

/** How often an open tab checks for a new version, in milliseconds. */
const UPDATE_CHECK_INTERVAL = 3600 * 1000

/** True once a new version is waiting; `applyUpdate()` switches to it. */
export const updateAvailable = ref(false)
/** True while the browser offers to install the app. */
export const installAvailable = ref(false)

let installPrompt: InstallPromptEvent | null = null
let waitingWorker: ServiceWorker | null = null

function offerUpdate(worker: ServiceWorker): void {
    // Without a controller this is the first install, not an update.
    if (navigator.serviceWorker.controller) {
        waitingWorker = worker
        updateAvailable.value = true
    }
}

/**
 * Watches the registration directly: workbox-window, which `registerSW()` uses, doesn't report updates that the
 * periodic check finds. A reload always gets the new version, since `index.html` isn't cached; open tabs need the
 * check to offer it.
 */
export function watchForUpdates(registration: ServiceWorkerRegistration): void {
    if (registration.waiting) {
        offerUpdate(registration.waiting)
    }
    registration.addEventListener('updatefound', () => {
        const worker = registration.installing
        worker?.addEventListener('statechange', () => {
            if (worker.state === 'installed') {
                offerUpdate(worker)
            }
        })
    })

    const check = (): void => void registration.update().catch(() => {})
    setInterval(check, UPDATE_CHECK_INTERVAL)
    document.addEventListener('visibilitychange', () => {
        if (!document.hidden) {
            check()
        }
    })
}

export function initPWA(): void {
    addEventListener('beforeinstallprompt', (event) => {
        event.preventDefault()
        installPrompt = event as InstallPromptEvent
        installAvailable.value = true
    })
    addEventListener('appinstalled', () => {
        installPrompt = null
        installAvailable.value = false
    })

    // The Vite dev server has no service worker to register.
    if (import.meta.env.DEV || !window.isSecureContext || !('serviceWorker' in navigator)) {
        return
    }

    // Relative to the page's `<base>`, so it works under any proxy sub-path.
    navigator.serviceWorker.register(new URL('sw.js', document.baseURI), {scope: './'})
        .then(watchForUpdates)
        .catch(e => console.warn('registering the service worker failed', e))
}

/** Switch to the waiting version: it takes over, then the page reloads. */
export function applyUpdate(): void {
    if (!waitingWorker) {
        return
    }
    navigator.serviceWorker.addEventListener('controllerchange', () => location.reload(), {once: true})
    waitingWorker.postMessage({type: 'SKIP_WAITING'})
}

export async function install(): Promise<void> {
    const prompt = installPrompt
    installPrompt = null
    installAvailable.value = false
    await prompt?.prompt()
}
