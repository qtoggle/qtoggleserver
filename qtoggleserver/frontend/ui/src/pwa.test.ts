import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'

type Module = typeof import('./pwa')

class FakeWorker extends EventTarget {

    state = 'installing'
    postMessage = vi.fn()

    setState(state: string): void {
        this.state = state
        this.dispatchEvent(new Event('statechange'))
    }

}

class FakeRegistration extends EventTarget {

    installing: FakeWorker | null = null
    waiting: FakeWorker | null = null
    update = vi.fn(async () => {})

    find(worker: FakeWorker): void {
        this.installing = worker
        this.dispatchEvent(new Event('updatefound'))
    }

}

describe('pwa updates', () => {
    let pwa: Module
    let controller: object | null

    beforeEach(async () => {
        vi.useFakeTimers()
        controller = {}
        // A live getter; Object.assign() would copy the value once.
        const serviceWorker = new EventTarget()
        Object.defineProperty(serviceWorker, 'controller', {get: () => controller})
        vi.stubGlobal('navigator', {serviceWorker})
        vi.resetModules()
        pwa = await import('./pwa')
    })

    afterEach(() => {
        vi.unstubAllGlobals()
        vi.useRealTimers()
    })

    it('offers a new version once it is installed', () => {
        const registration = new FakeRegistration()
        pwa.watchForUpdates(registration as unknown as ServiceWorkerRegistration)
        const worker = new FakeWorker()
        registration.find(worker)
        expect(pwa.updateAvailable.value).toBe(false)
        worker.setState('installed')
        expect(pwa.updateAvailable.value).toBe(true)

        pwa.applyUpdate()
        expect(worker.postMessage).toHaveBeenCalledWith({type: 'SKIP_WAITING'})
    })

    it('offers a version that was already waiting', () => {
        const registration = new FakeRegistration()
        registration.waiting = new FakeWorker()
        pwa.watchForUpdates(registration as unknown as ServiceWorkerRegistration)
        expect(pwa.updateAvailable.value).toBe(true)
    })

    it('does not offer the first install as an update', () => {
        controller = null
        const registration = new FakeRegistration()
        pwa.watchForUpdates(registration as unknown as ServiceWorkerRegistration)
        const worker = new FakeWorker()
        registration.find(worker)
        worker.setState('installed')
        expect(pwa.updateAvailable.value).toBe(false)
    })

    it('checks for updates every hour', () => {
        const registration = new FakeRegistration()
        pwa.watchForUpdates(registration as unknown as ServiceWorkerRegistration)
        vi.advanceTimersByTime(3600 * 1000)
        expect(registration.update).toHaveBeenCalledOnce()
    })
})
