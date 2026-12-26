import {AccessLevel} from '@/api/access'
import {inBackground} from '@/api/client'
import {getCredentials} from '@/api/credentials'
import {
    getDashboardPanels, getDevice, getDriverProfiles, getEventHandlers, getFrontendSettings, getPeripherals, getPorts,
    getPrefs, getSlaveDevices
} from '@/api/endpoints'
import type {APIError} from '@/api/errors'
import type {ServerEvent} from '@/api/types'
import {config} from '@/config'
import {useConnectionStore} from '@/stores/connection'
import {useDataStore} from '@/stores/data'
import {throttle} from '@/utils/debounce'
import type {Debounced} from '@/utils/debounce'

import {matchExpectedEvent} from './expected'
import {Listener, RETRY_INTERVAL} from './listener'
import {deleteSnapshot, readSnapshot, snapshotKey, writeSnapshot} from './snapshot'

export type BatchSubscriber = (events: ServerEvent[]) => void

/** Milliseconds between snapshot saves, at most. */
const SNAPSHOT_SAVE_DELAY = 5000
/** Port values change all the time and are fetched again on start, so they alone are saved far less often. */
const VALUE_SAVE_DELAY = 60000
/** Store actions that change data worth saving. */
const SAVED_ACTIONS = new Set(['setLoaded', 'applyEvent'])

let listener: Listener | null = null
let accessLevel = AccessLevel.None
/** Bumped by each start and stop, so loads of an older run are dropped. */
let generation = 0
let loading = false
let reloadNeeded = false
/** Events that arrive while loading; applied after the loaded data, in order. */
let pendingEvents: ServerEvent[] = []
let retryTimer: ReturnType<typeof setTimeout> | null = null
const batchSubscribers = new Set<BatchSubscriber>()
let snapshotSavers: Debounced[] = []
let currentSnapshotKey: string | null = null
let stopWatchingStore: (() => void) | null = null

/**
 * Get each batch of live events before the data store applies them, so the old state can be compared with the new.
 * Events that arrive while loading are left out: the loaded data already has their changes.
 */
export function subscribeBeforeApply(subscriber: BatchSubscriber): () => void {
    batchSubscribers.add(subscriber)

    return () => batchSubscribers.delete(subscriber)
}

/** Load all data the access level allows, then keep it in sync. Restarts if already running. */
export function startSync(level: AccessLevel): void {
    stopSync()
    // Never show data loaded for another access level.
    if (level !== accessLevel) {
        useDataStore().clear()
    }
    accessLevel = level

    // Listening needs at least view-only access.
    if (level < AccessLevel.ViewOnly) {
        useConnectionStore().setStatus('idle')
        return
    }

    reloadNeeded = true
    useConnectionStore().setStatus('connecting')
    listener = new Listener({onConnected, onEvents, onError})
    listener.start()
    useSnapshot(snapshotKey(config.base_prefix, getCredentials()?.username ?? '', level))
}

/** Show the saved snapshot until the server answers, and keep saving the data as it changes. */
function useSnapshot(key: string): void {
    currentSnapshotKey = key
    const startGeneration = generation
    const data = useDataStore()

    void readSnapshot(key).then((snapshot) => {
        // Data from the server is newer; never replace it with the snapshot.
        if (snapshot && startGeneration === generation && !data.loaded) {
            data.setLoaded(snapshot, 'snapshot')
        }
    })

    const saver = throttle(() => {
        if (data.loaded) {
            void writeSnapshot(key, data.toLoadedData())
        }
    }, SNAPSHOT_SAVE_DELAY)
    const valueSaver = throttle(() => saver.call(), VALUE_SAVE_DELAY)
    // The value saver goes first, so flushing it still reaches the main saver.
    snapshotSavers = [valueSaver, saver]
    // Not `$subscribe()`: its deep watch walks the whole store on every value change.
    stopWatchingStore = data.$onAction(({name, args, after}) => {
        // A restored snapshot is already saved.
        if (SAVED_ACTIONS.has(name) && args[1] !== 'snapshot') {
            const valueOnly = name === 'applyEvent' && (args[0] as ServerEvent).type === 'value-change'
            after(() => (valueOnly ? valueSaver : saver).call())
        }
    }, true)
}

/** Save now, for example before the page goes away. */
export function flushSnapshot(): void {
    snapshotSavers.forEach(saver => saver.flush())
}

/**
 * Stop syncing while the tab is hidden, and start again (with a full reload) when it's back, as in the old UI.
 * `getLevel` returns the access level to sync with, or null before the session is known.
 */
export function pauseWhileHidden(getLevel: () => AccessLevel | null): () => void {
    function onChange(): void {
        const level = getLevel()
        if (level == null) {
            return
        }
        if (document.hidden) {
            stopSync()
        }
        else {
            startSync(level)
        }
    }

    document.addEventListener('visibilitychange', onChange)

    return () => document.removeEventListener('visibilitychange', onChange)
}

/** Stop syncing and delete the snapshot, so no data stays behind after logout. */
export async function stopSyncAndForget(): Promise<void> {
    const key = currentSnapshotKey
    stopSync()
    if (key) {
        await deleteSnapshot(key)
    }
}

export function stopSync(): void {
    flushSnapshot()
    snapshotSavers = []
    currentSnapshotKey = null
    stopWatchingStore?.()
    stopWatchingStore = null
    generation++
    listener?.stop()
    listener = null
    loading = false
    pendingEvents = []
    if (retryTimer != null) {
        clearTimeout(retryTimer)
        retryTimer = null
    }
}

function onConnected(): void {
    useConnectionStore().setStatus('connected')
    // The first response means the server queues events for our session, so nothing is missed from here on.
    if (reloadNeeded && !loading) {
        void load()
    }
}

function onError(error: APIError, retrySeconds: number): void {
    useConnectionStore().setStatus('disconnected', error, retrySeconds)
    // Events may get lost while disconnected.
    reloadNeeded = true
}

function onEvents(events: ServerEvent[]): void {
    events.forEach(matchExpectedEvent)
    if (!loading && useDataStore().loaded) {
        for (const subscriber of batchSubscribers) {
            subscriber(events)
        }
    }

    for (const event of events) {
        if (loading) {
            pendingEvents.push(event)
        }
        else {
            applyEvent(event)
        }
    }
}

function applyEvent(event: ServerEvent): void {
    if (event.type === 'full-update') {
        reloadNeeded = true
        if (!loading) {
            void load()
        }
    }
    else {
        const data = useDataStore()
        // A renamed peripheral comes as an update under its new name, with nothing to say the old one is gone.
        const renamed = event.type === 'peripheral-update' && !data.peripherals[event.params.id]
        data.applyEvent(event)
        if (renamed) {
            void refreshPeripherals()
        }
    }
}

async function refreshPeripherals(): Promise<void> {
    const startGeneration = generation
    try {
        const peripherals = await inBackground(getPeripherals)
        if (startGeneration === generation) {
            useDataStore().setPeripherals(peripherals)
        }
    }
    catch (e) {
        console.error('loading peripherals failed', e)
    }
}

async function load(): Promise<void> {
    const loadGeneration = generation
    const isAdmin = accessLevel >= AccessLevel.Admin
    const canView = accessLevel >= AccessLevel.ViewOnly
    reloadNeeded = false
    loading = true
    if (retryTimer != null) {
        clearTimeout(retryTimer)
        retryTimer = null
    }

    // Only the first load keeps the user waiting; reloads happen behind data already shown.
    const start = useDataStore().loaded ? inBackground : <T>(f: () => T): T => f()
    try {
        const [
            mainDevice, ports, slaves, peripherals, eventHandlers, peripheralProfiles, handlerProfiles, prefs, panels,
            settings
        ] = await start(() => Promise.all([
            isAdmin ? getDevice() : null,
            canView ? getPorts() : [],
            isAdmin && config.slaves_enabled ? getSlaveDevices() : [],
            isAdmin ? getPeripherals() : [],
            isAdmin ? getEventHandlers() : [],
            isAdmin ? getDriverProfiles('peripheral') : [],
            isAdmin ? getDriverProfiles('event-handler') : [],
            canView ? getPrefs() : {},
            canView ? getDashboardPanels() : [],
            canView ? getFrontendSettings() : {}
        ]))
        if (loadGeneration !== generation) {
            return
        }

        useDataStore().setLoaded({
            mainDevice, ports, slaves, peripherals, eventHandlers,
            driverProfiles: {'peripheral': peripheralProfiles, 'event-handler': handlerProfiles},
            prefs: prefs ?? {}, panels: panels ?? [], settings: settings ?? {}
        })
    }
    catch (e) {
        if (loadGeneration !== generation) {
            return
        }

        console.error('loading data failed', e)
        reloadNeeded = true
        retryTimer = setTimeout(() => {
            retryTimer = null
            if (loadGeneration === generation && reloadNeeded && !loading) {
                void load()
            }
        }, RETRY_INTERVAL * 1000)
    }
    finally {
        if (loadGeneration === generation) {
            loading = false
            const events = pendingEvents
            pendingEvents = []
            events.forEach(applyEvent)
        }
    }
}
