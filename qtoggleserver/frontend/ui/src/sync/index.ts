import {AccessLevel} from '@/api/access'
import {getCredentials} from '@/api/credentials'
import {getDevice, getPorts, getPrefs, getSlaveDevices} from '@/api/endpoints'
import type {APIError} from '@/api/errors'
import type {ServerEvent} from '@/api/types'
import {config} from '@/config'
import {useConnectionStore} from '@/stores/connection'
import {useDataStore} from '@/stores/data'
import {debounce} from '@/utils/debounce'
import type {Debounced} from '@/utils/debounce'

import {Listener, RETRY_INTERVAL} from './listener'
import {deleteSnapshot, readSnapshot, snapshotKey, writeSnapshot} from './snapshot'

export type EventSubscriber = (event: ServerEvent) => void

/** Milliseconds between snapshot saves, at most. */
const SNAPSHOT_SAVE_DELAY = 5000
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
const subscribers = new Set<EventSubscriber>()
let snapshotSaver: Debounced | null = null
let currentSnapshotKey: string | null = null
let stopWatchingStore: (() => void) | null = null

/** Get every server event, after the data store has applied it. Returns a function that unsubscribes. */
export function subscribe(subscriber: EventSubscriber): () => void {
    subscribers.add(subscriber)

    return () => subscribers.delete(subscriber)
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
            data.setLoaded(snapshot)
        }
    })

    const saver = debounce(() => {
        if (data.loaded) {
            void writeSnapshot(key, data.toLoadedData())
        }
    }, SNAPSHOT_SAVE_DELAY)
    snapshotSaver = saver
    // Not `$subscribe()`: its deep watch walks the whole store on every value change.
    stopWatchingStore = data.$onAction(({name, after}) => {
        if (SAVED_ACTIONS.has(name)) {
            after(() => saver.call())
        }
    }, true)
}

/** Save now, for example before the page goes away. */
export function flushSnapshot(): void {
    snapshotSaver?.flush()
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
    snapshotSaver = null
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
        useDataStore().applyEvent(event)
    }

    for (const subscriber of subscribers) {
        subscriber(event)
    }
}

async function load(): Promise<void> {
    const loadGeneration = generation
    const isAdmin = accessLevel >= AccessLevel.Admin
    const canView = accessLevel >= AccessLevel.ViewOnly
    reloadNeeded = false
    loading = true

    try {
        const [mainDevice, ports, slaves, prefs] = await Promise.all([
            isAdmin ? getDevice() : null,
            canView ? getPorts() : [],
            isAdmin && config.slaves_enabled ? getSlaveDevices() : [],
            canView ? getPrefs() : {}
        ])
        if (loadGeneration !== generation) {
            return
        }

        useDataStore().setLoaded({mainDevice, ports, slaves, prefs: prefs ?? {}})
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
