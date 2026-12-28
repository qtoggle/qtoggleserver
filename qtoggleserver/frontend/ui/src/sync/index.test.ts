import {createPinia, setActivePinia} from 'pinia'
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'

import {AccessLevel} from '@/api/access'
import {
    getDashboardPanels, getDevice, getEventHandlers, getFrontendSettings, getPeripherals, getPorts, getPrefs,
    getDriverProfiles, getSlaveDevices, listen
} from '@/api/endpoints'
import {APIError} from '@/api/errors'
import type {Peripheral, Port, ServerEvent} from '@/api/types'
import {useConnectionStore} from '@/stores/connection'
import {useDataStore} from '@/stores/data'

import {setCredentials} from '@/api/credentials'

import {
    flushSnapshot, pauseWhileHidden, startSync, stopSync, stopSyncAndForget, subscribeBeforeApply
} from './index'
import {deleteSnapshot, readSnapshot, writeSnapshot} from './snapshot'

vi.mock('@/api/endpoints', () => ({
    listen: vi.fn(),
    getDevice: vi.fn(),
    getPorts: vi.fn(),
    getSlaveDevices: vi.fn(),
    getPeripherals: vi.fn(),
    getEventHandlers: vi.fn(),
    getDriverProfiles: vi.fn(),
    getPrefs: vi.fn(),
    getDashboardPanels: vi.fn(),
    getFrontendSettings: vi.fn()
}))

vi.mock('./snapshot', async importOriginal => ({
    ...await importOriginal<typeof import('./snapshot')>(),
    readSnapshot: vi.fn(async () => null),
    writeSnapshot: vi.fn(async () => {}),
    deleteSnapshot: vi.fn(async () => {})
}))

function makePort(id: string, value: Port['value'] = false): Port {
    return {id, type: 'boolean', display_name: '', writable: true, enabled: true, value}
}

describe('sync', () => {
    let listenQueue: {resolve(events: ServerEvent[]): void, reject(error: Error): void}[]

    beforeEach(() => {
        vi.useFakeTimers()
        setActivePinia(createPinia())
        listenQueue = []
        vi.mocked(listen).mockImplementation(() => new Promise((resolve, reject) => {
            listenQueue.push({resolve, reject})
        }))
        vi.mocked(getDevice).mockResolvedValue({name: 'main', display_name: '', version: '1', api_version: '1.4',
            flags: []})
        vi.mocked(getPorts).mockResolvedValue([makePort('a')])
        vi.mocked(getSlaveDevices).mockResolvedValue([])
        vi.mocked(getPeripherals).mockResolvedValue([])
        vi.mocked(getEventHandlers).mockResolvedValue([])
        vi.mocked(getDriverProfiles).mockResolvedValue([])
        vi.mocked(getPrefs).mockResolvedValue({theme: 'dark'})
        vi.mocked(getDashboardPanels).mockResolvedValue([{type: 'panel', name: 'Lights'}])
        vi.mocked(getFrontendSettings).mockResolvedValue({port_groups: {}})
    })

    afterEach(() => {
        stopSync()
        vi.useRealTimers()
        vi.clearAllMocks()
        vi.mocked(readSnapshot).mockImplementation(async () => null)
    })

    async function answerListen(events: ServerEvent[] = []): Promise<void> {
        listenQueue.shift()!.resolve(events)
        await vi.advanceTimersByTimeAsync(0)
    }

    it('loads everything an admin may see after the first listen response', async () => {
        startSync(AccessLevel.Admin)
        expect(useConnectionStore().status).toBe('connecting')
        expect(getPorts).not.toHaveBeenCalled()

        await answerListen()
        const data = useDataStore()
        expect(useConnectionStore().status).toBe('connected')
        expect(data.loaded).toBe(true)
        expect(data.mainDevice?.name).toBe('main')
        expect(Object.keys(data.ports)).toEqual(['a'])
        expect(data.prefs).toEqual({theme: 'dark'})
        expect(data.panels).toEqual([{type: 'panel', name: 'Lights'}])
        expect(data.settings).toEqual({port_groups: {}})
        expect(getSlaveDevices).toHaveBeenCalledOnce()
    })

    it('loads event handlers', async () => {
        const handler = {
            id: 'h', driver: 'a.B', error: null, driver_display_name: 'B', display_name: '', enabled: true,
            testable: false, profile_id: null, params: {}
        }
        vi.mocked(getEventHandlers).mockResolvedValueOnce([handler])
        startSync(AccessLevel.Admin)
        await answerListen()
        expect(useDataStore().eventHandlers).toEqual({h: handler})
    })

    it('loads the profiles of each kind', async () => {
        const profile = {id: 'p', driver: 'a.B', driver_display_name: 'B', display_name: '', params: {}, error: null}
        vi.mocked(getDriverProfiles).mockImplementation(async kind => [{...profile, id: `${kind}1`}])
        startSync(AccessLevel.Admin)
        await answerListen()
        expect(useDataStore().driverProfiles).toEqual({
            'peripheral': {peripheral1: {...profile, id: 'peripheral1'}},
            'event-handler': {'event-handler1': {...profile, id: 'event-handler1'}}
        })
    })

    it('loads peripherals, and reloads them after an update under an unknown id', async () => {
        const peripheral = (id: string): Peripheral => ({
            id, name: id, display_name: '', driver: 'a.B', error: null, driver_display_name: 'B', profile_id: null,
            params: {}, force_enabled: null, enabled: true, online: true, ports: []
        })
        vi.mocked(getPeripherals).mockResolvedValueOnce([peripheral('old')])
        startSync(AccessLevel.Admin)
        await answerListen()
        const data = useDataStore()
        expect(Object.keys(data.peripherals)).toEqual(['old'])

        vi.mocked(getPeripherals).mockResolvedValueOnce([peripheral('new')])
        await answerListen([{type: 'peripheral-update', params: peripheral('new')}])
        expect(Object.keys(data.peripherals)).toEqual(['new'])

        await answerListen([{type: 'peripheral-update', params: peripheral('new')}])
        expect(getPeripherals).toHaveBeenCalledTimes(2)
    })

    it('does not load admin data for lower levels', async () => {
        startSync(AccessLevel.ViewOnly)
        await answerListen()
        expect(getDevice).not.toHaveBeenCalled()
        expect(getSlaveDevices).not.toHaveBeenCalled()
        expect(getPeripherals).not.toHaveBeenCalled()
        expect(useDataStore().loaded).toBe(true)
    })

    it('applies events that arrive while loading after the loaded data', async () => {
        let resolvePorts!: (ports: Port[]) => void
        vi.mocked(getPorts).mockImplementationOnce(() => new Promise((resolve) => {
            resolvePorts = resolve
        }))

        startSync(AccessLevel.ViewOnly)
        await answerListen()
        await answerListen([{type: 'value-change', params: {id: 'a', value: true}}])
        expect(useDataStore().loaded).toBe(false)

        resolvePorts([makePort('a', false)])
        await vi.advanceTimersByTimeAsync(0)
        expect(useDataStore().ports.a!.value).toBe(true)
    })

    it('reloads after reconnecting', async () => {
        startSync(AccessLevel.ViewOnly)
        await answerListen()
        expect(getPorts).toHaveBeenCalledOnce()

        listenQueue.shift()!.reject(new APIError('disconnected', 0, 'lost'))
        await vi.advanceTimersByTimeAsync(0)
        expect(useConnectionStore().status).toBe('disconnected')
        expect(useConnectionStore().retrySeconds).toBe(1)

        await vi.advanceTimersByTimeAsync(1000)
        await answerListen()
        expect(useConnectionStore().status).toBe('connected')
        expect(getPorts).toHaveBeenCalledTimes(2)
    })

    it('reloads on full-update', async () => {
        startSync(AccessLevel.ViewOnly)
        await answerListen()

        await answerListen([{type: 'full-update', params: {}}, {type: 'value-change', params: {id: 'a', value: true}}])
        expect(getPorts).toHaveBeenCalledTimes(2)
    })

    it('retries a failed load', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {})
        vi.mocked(getPorts).mockRejectedValueOnce(new APIError('busy', 503, 'busy'))
        startSync(AccessLevel.ViewOnly)
        await answerListen()
        expect(useDataStore().loaded).toBe(false)

        await vi.advanceTimersByTimeAsync(3000)
        expect(getPorts).toHaveBeenCalledTimes(2)
        expect(useDataStore().loaded).toBe(true)
    })

    it('does not listen without view-only access', () => {
        startSync(AccessLevel.None)
        expect(listen).not.toHaveBeenCalled()
        expect(useConnectionStore().status).toBe('idle')
    })

    it('clears data loaded for another access level', async () => {
        startSync(AccessLevel.Admin)
        await answerListen()
        expect(useDataStore().mainDevice).not.toBeNull()

        startSync(AccessLevel.None)
        const data = useDataStore()
        expect(data.loaded).toBe(false)
        expect(data.mainDevice).toBeNull()
        expect(data.ports).toEqual({})
    })

    it('keeps data when restarting with the same access level', async () => {
        startSync(AccessLevel.ViewOnly)
        await answerListen()
        startSync(AccessLevel.ViewOnly)
        expect(Object.keys(useDataStore().ports)).toEqual(['a'])
    })

    it('shows the snapshot until the server answers', async () => {
        vi.mocked(readSnapshot).mockResolvedValueOnce({mainDevice: null, ports: [makePort('old', true)], slaves: [],
            peripherals: [],
            prefs: {}, panels: [], settings: {}})
        setCredentials('viewer', 'x')
        startSync(AccessLevel.ViewOnly)
        await vi.advanceTimersByTimeAsync(0)
        expect(readSnapshot).toHaveBeenCalledWith(`/|viewer|${AccessLevel.ViewOnly}`)
        expect(Object.keys(useDataStore().ports)).toEqual(['old'])
        expect(useDataStore().fromServer).toBe(false)

        await vi.advanceTimersByTimeAsync(5000)
        expect(writeSnapshot).not.toHaveBeenCalled()

        await answerListen()
        expect(Object.keys(useDataStore().ports)).toEqual(['a'])
        expect(useDataStore().fromServer).toBe(true)
    })

    it('never replaces server data with a late snapshot', async () => {
        let resolveSnapshot!: (data: Awaited<ReturnType<typeof readSnapshot>>) => void
        vi.mocked(readSnapshot).mockImplementationOnce(() => new Promise((resolve) => {
            resolveSnapshot = resolve
        }))
        startSync(AccessLevel.ViewOnly)
        await answerListen()

        resolveSnapshot({mainDevice: null, ports: [makePort('old')], slaves: [], peripherals: [], prefs: {},
            panels: [], settings: {}})
        await vi.advanceTimersByTimeAsync(0)
        expect(Object.keys(useDataStore().ports)).toEqual(['a'])
    })

    it('saves loaded data at most every 5 seconds', async () => {
        startSync(AccessLevel.ViewOnly)
        await answerListen()
        await answerListen([{type: 'value-change', params: {id: 'a', value: true}}])
        expect(writeSnapshot).not.toHaveBeenCalled()

        await vi.advanceTimersByTimeAsync(5000)
        expect(writeSnapshot).toHaveBeenCalledOnce()
        const [key, data] = vi.mocked(writeSnapshot).mock.lastCall!
        expect(key).toContain(`|${AccessLevel.ViewOnly}`)
        expect(data.ports).toEqual([makePort('a', true)])

        // Saving must not schedule another save.
        await vi.advanceTimersByTimeAsync(20000)
        expect(writeSnapshot).toHaveBeenCalledOnce()
    })

    it('keeps saving while events keep coming', async () => {
        startSync(AccessLevel.ViewOnly)
        await answerListen()
        for (let i = 0; i < 12; i++) {
            await answerListen([{type: 'port-update', params: {...makePort('a'), display_name: `A${i}`}}])
            await vi.advanceTimersByTimeAsync(1000)
        }
        expect(writeSnapshot).toHaveBeenCalledTimes(2)
    })

    it('saves changes of values alone at most once a minute', async () => {
        startSync(AccessLevel.ViewOnly)
        await answerListen()
        await vi.advanceTimersByTimeAsync(5000)
        expect(writeSnapshot).toHaveBeenCalledOnce()

        for (let i = 0; i < 30; i++) {
            await answerListen([{type: 'value-change', params: {id: 'a', value: i % 2 === 0}}])
            await vi.advanceTimersByTimeAsync(1000)
        }
        expect(writeSnapshot).toHaveBeenCalledOnce()
        await vi.advanceTimersByTimeAsync(35000)
        expect(writeSnapshot).toHaveBeenCalledTimes(2)
    })

    it('does not overwrite the snapshot with partial data while loading fails', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {})
        vi.mocked(getPorts).mockRejectedValue(new APIError('busy', 503, 'busy'))
        startSync(AccessLevel.ViewOnly)
        await answerListen()
        await answerListen([{type: 'port-add', params: makePort('b')}])
        expect(useDataStore().ports.b).toBeDefined()

        await vi.advanceTimersByTimeAsync(10000)
        expect(useDataStore().loaded).toBe(false)
        expect(writeSnapshot).not.toHaveBeenCalled()
    })

    it('keeps one retry timer when a load fails again after reconnecting', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {})
        vi.mocked(getPorts).mockRejectedValue(new APIError('busy', 503, 'busy'))
        startSync(AccessLevel.ViewOnly)
        await answerListen()
        expect(getPorts).toHaveBeenCalledOnce()

        listenQueue.shift()!.reject(new APIError('disconnected', 0, 'lost'))
        await vi.advanceTimersByTimeAsync(1000)
        await answerListen()
        expect(getPorts).toHaveBeenCalledTimes(2)

        // The first retry timer is gone, so only the newest one loads again.
        await vi.advanceTimersByTimeAsync(3500)
        expect(getPorts).toHaveBeenCalledTimes(3)
    })

    it('saves pending changes when flushed or stopped', async () => {
        startSync(AccessLevel.ViewOnly)
        await answerListen()
        flushSnapshot()
        expect(writeSnapshot).toHaveBeenCalledOnce()

        await answerListen([{type: 'value-change', params: {id: 'a', value: true}}])
        stopSync()
        expect(writeSnapshot).toHaveBeenCalledTimes(2)
    })

    it('deletes the snapshot after saving pending changes, on forget', async () => {
        setCredentials('admin', 'x')
        startSync(AccessLevel.Admin)
        await answerListen()
        await stopSyncAndForget()
        expect(writeSnapshot).toHaveBeenCalledOnce()
        expect(deleteSnapshot).toHaveBeenCalledWith(`/|admin|${AccessLevel.Admin}`)
        expect(vi.mocked(deleteSnapshot).mock.invocationCallOrder[0]!)
            .toBeGreaterThan(vi.mocked(writeSnapshot).mock.invocationCallOrder[0]!)

        vi.mocked(deleteSnapshot).mockClear()
        await stopSyncAndForget()
        expect(deleteSnapshot).not.toHaveBeenCalled()
    })

    it('passes live batches to before-apply subscribers before the store changes', async () => {
        const seen: unknown[] = []
        const unsubscribe = subscribeBeforeApply(() => {
            seen.push(useDataStore().ports.a?.value ?? null)
        })
        startSync(AccessLevel.ViewOnly)
        await answerListen()
        await answerListen([{type: 'value-change', params: {id: 'a', value: true}}])
        unsubscribe()
        expect(seen).toEqual([false])
        expect(useDataStore().ports.a!.value).toBe(true)
    })

    it('skips before-apply subscribers for events that arrive while loading', async () => {
        const subscriber = vi.fn()
        const unsubscribe = subscribeBeforeApply(subscriber)
        vi.mocked(getPorts).mockImplementationOnce(() => new Promise(() => {}))
        startSync(AccessLevel.ViewOnly)
        await answerListen()
        await answerListen([{type: 'value-change', params: {id: 'a', value: true}}])
        unsubscribe()
        expect(subscriber).not.toHaveBeenCalled()
    })

    it('pauses while the tab is hidden and reloads when it is back', async () => {
        const stopWatching = pauseWhileHidden(() => AccessLevel.ViewOnly)
        startSync(AccessLevel.ViewOnly)
        await answerListen()
        expect(getPorts).toHaveBeenCalledOnce()

        const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true)
        document.dispatchEvent(new Event('visibilitychange'))
        expect(listenQueue).toHaveLength(1)
        listenQueue.shift()!.resolve([])
        await vi.advanceTimersByTimeAsync(1000)
        expect(listenQueue).toHaveLength(0)

        hidden.mockReturnValue(false)
        document.dispatchEvent(new Event('visibilitychange'))
        await answerListen()
        expect(getPorts).toHaveBeenCalledTimes(2)
        stopWatching()
        hidden.mockRestore()
    })

    it('drops a load that finishes after stopping', async () => {
        let resolvePorts!: (ports: Port[]) => void
        vi.mocked(getPorts).mockImplementationOnce(() => new Promise((resolve) => {
            resolvePorts = resolve
        }))
        startSync(AccessLevel.ViewOnly)
        await answerListen()
        stopSync()

        resolvePorts([makePort('a')])
        await vi.advanceTimersByTimeAsync(0)
        expect(useDataStore().loaded).toBe(false)
    })
})
