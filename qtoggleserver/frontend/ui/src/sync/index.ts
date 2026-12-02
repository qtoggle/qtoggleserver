import {AccessLevel} from '@/api/access'
import {getDevice, getPorts, getPrefs, getSlaveDevices} from '@/api/endpoints'
import type {APIError} from '@/api/errors'
import type {ServerEvent} from '@/api/types'
import {config} from '@/config'
import {useConnectionStore} from '@/stores/connection'
import {useDataStore} from '@/stores/data'

import {Listener, RETRY_INTERVAL} from './listener'

export type EventSubscriber = (event: ServerEvent) => void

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
}

export function stopSync(): void {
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
