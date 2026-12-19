import {defineStore} from 'pinia'
import {computed, ref, toRaw} from 'vue'

import {sessionId} from '@/api/client'
import {putDashboardPanels, putPrefs} from '@/api/endpoints'
import type {DashboardNode, DeviceAttrs, Peripheral, Port, Prefs, ServerEvent, SlaveDevice} from '@/api/types'
import {peripheralsByPort} from '@/peripherals/peripherals'
import {debounce} from '@/utils/debounce'
import {deepEqual} from '@/utils/deep-equal'

/** Make `target` hold `items`, replacing only entries that changed, so views of unchanged ones don't redraw. */
function reconcile<T>(target: Record<string, T>, items: T[], keyOf: (item: T) => string): void {
    // Compared raw: reading through reactive proxies makes this many times slower, and nothing here needs tracking.
    const raw = toRaw(target)
    const keys = new Set<string>()
    for (const item of items) {
        const key = keyOf(item)
        keys.add(key)
        if (!deepEqual(raw[key], item)) {
            target[key] = item
        }
    }

    for (const key of Object.keys(raw)) {
        if (!keys.has(key)) {
            delete target[key]
        }
    }
}

export interface LoadedData {
    mainDevice: DeviceAttrs | null
    ports: Port[]
    slaves: SlaveDevice[]
    peripherals: Peripheral[]
    prefs: Prefs
    panels: DashboardNode[]
}

/** Prefs are saved at most every second, as in the old UI. */
const PREFS_SAVE_DELAY = 1000

/** What the server told us about the main device, its ports and its slaves. */
export const useDataStore = defineStore('data', () => {
    const loaded = ref(false)
    /** False while showing a snapshot, until the server's data has loaded. */
    const fromServer = ref(false)
    /** Counts loads from the server, so views that fetch their own data, such as charts, know when to refetch. */
    const loadCount = ref(0)
    /** Only loaded for admins. */
    const mainDevice = ref<DeviceAttrs | null>(null)
    const ports = ref<Record<string, Port>>({})
    /** Only loaded for admins, when slaves are enabled. */
    const slaves = ref<Record<string, SlaveDevice>>({})
    /** Only loaded for admins. */
    const peripherals = ref<Record<string, Peripheral>>({})
    /** The peripheral of each port that has one, by port id; empty for non-admins. */
    const portPeripherals = computed(() => peripheralsByPort(Object.values(peripherals.value)))
    const prefs = ref<Prefs>({})
    /** Counts dashboard changes made by other clients, so edits in progress can be dropped. */
    const externalDashboardChanges = ref(0)
    /** The dashboard's top level groups and panels. */
    const panels = ref<DashboardNode[]>([])

    // Saves sent but not answered yet, and delayed saves that forms send on `flushSaves()`.
    let savesPending = 0
    const flushers = new Set<() => void>()

    async function counted<T>(saving: Promise<T>): Promise<T> {
        savesPending++
        try {
            return await saving
        }
        finally {
            savesPending--
        }
    }

    const prefsSaver = debounce(() => {
        counted(putPrefs(prefs.value)).catch(e => console.error('saving prefs failed', e))
    }, PREFS_SAVE_DELAY)

    /** Registers a delayed save to send when the page is about to close; returns its removal. */
    function onFlush(flush: () => void): () => void {
        flushers.add(flush)
        return () => flushers.delete(flush)
    }

    /** Sends all delayed saves now. True while any save is unanswered, when leaving the page would lose it. */
    function flushSaves(): boolean {
        flushers.forEach(flush => flush())
        prefsSaver.flush()
        return savesPending > 0
    }

    function setLoaded(data: LoadedData, source: 'server' | 'snapshot' = 'server'): void {
        if (!deepEqual(toRaw(mainDevice.value), data.mainDevice)) {
            mainDevice.value = data.mainDevice
        }
        reconcile(ports.value, data.ports, port => port.id)
        reconcile(slaves.value, data.slaves, slave => slave.name)
        reconcile(peripherals.value, data.peripherals ?? [], peripheral => peripheral.id)
        if (!deepEqual(toRaw(prefs.value), data.prefs)) {
            prefs.value = data.prefs
        }
        if (!deepEqual(toRaw(panels.value), data.panels)) {
            panels.value = data.panels
        }
        loaded.value = true
        fromServer.value = source === 'server'
        if (source === 'server') {
            loadCount.value++
        }
    }

    /** Raw objects, not reactive proxies, which make saving the snapshot many times slower. */
    function toLoadedData(): LoadedData {
        return {
            mainDevice: toRaw(mainDevice.value),
            ports: Object.values(toRaw(ports.value)),
            slaves: Object.values(toRaw(slaves.value)),
            peripherals: Object.values(toRaw(peripherals.value)),
            prefs: toRaw(prefs.value),
            panels: toRaw(panels.value)
        }
    }

    function clear(): void {
        loaded.value = false
        fromServer.value = false
        mainDevice.value = null
        ports.value = {}
        slaves.value = {}
        peripherals.value = {}
        prefs.value = {}
        panels.value = []
    }

    function applyEvent(event: ServerEvent): void {
        switch (event.type) {
            case 'value-change': {
                const port = ports.value[event.params.id]
                if (port) {
                    port.value = event.params.value
                }
                break
            }
            case 'port-add':
            case 'port-update':
                ports.value[event.params.id] = event.params
                break
            case 'port-remove':
                delete ports.value[event.params.id]
                break
            case 'device-update':
                mainDevice.value = event.params
                break
            case 'slave-device-add':
            case 'slave-device-update':
                slaves.value[event.params.name] = event.params
                break
            case 'slave-device-remove':
                delete slaves.value[event.params.name]
                break
            case 'peripheral-add':
            case 'peripheral-update':
                peripherals.value[event.params.id] = event.params
                break
            case 'peripheral-remove':
                delete peripherals.value[event.params.id]
                break
            case 'dashboard-update':
                panels.value = event.params.panels
                if (event.session_id !== sessionId) {
                    externalDashboardChanges.value++
                }
                break
        }
    }

    /** Put in what the server answered to a change, ahead of its event; `replacedId` is the id it had before. */
    function setPeripheral(peripheral: Peripheral, replacedId?: string): void {
        if (replacedId && replacedId !== peripheral.id) {
            delete peripherals.value[replacedId]
        }
        peripherals.value[peripheral.id] = peripheral
    }

    /** Replace all peripherals with a fresh list. */
    function setPeripherals(items: Peripheral[]): void {
        reconcile(peripherals.value, items, peripheral => peripheral.id)
    }

    /** Read a pref by path, as in the old UI's `dashboard.default_panel`. */
    function getPref(path: string[]): unknown {
        let node: unknown = prefs.value
        for (const key of path) {
            node = node && typeof node === 'object' ? (node as Record<string, unknown>)[key] : undefined
        }

        return node
    }

    let panelsSaving: Promise<unknown> = Promise.resolve()

    /** Show a changed dashboard at once and save it, one save at a time; a failed save puts the old one back. */
    async function savePanels(next: DashboardNode[]): Promise<void> {
        const previous = panels.value
        panels.value = next
        const saving = counted(panelsSaving.then(() => putDashboardPanels(next)))
        panelsSaving = saving.catch(() => undefined)
        try {
            await saving
        }
        catch (e) {
            if (toRaw(panels.value) === next) {
                panels.value = previous
            }
            throw e
        }
    }

    /** Set a pref by path, keeping all others, and save soon. */
    function setPref(path: string[], value: unknown): void {
        const root = structuredClone(toRaw(prefs.value))
        let node = root
        for (const key of path.slice(0, -1)) {
            const child = node[key]
            node[key] = child && typeof child === 'object' && !Array.isArray(child) ? child : {}
            node = node[key] as Prefs
        }
        node[path.at(-1)!] = value
        prefs.value = root
        prefsSaver.call()
    }

    /** Remove a pref by path, keeping all others, and save soon. Nothing happens if it is not there. */
    function removePref(path: string[]): void {
        if (getPref(path) === undefined) {
            return
        }
        const root = structuredClone(toRaw(prefs.value))
        let node = root
        for (const key of path.slice(0, -1)) {
            node = node[key] as Prefs
        }
        delete node[path.at(-1)!]
        prefs.value = root
        prefsSaver.call()
    }

    return {
        loaded, fromServer, loadCount, externalDashboardChanges, savePanels, mainDevice, ports, slaves, peripherals,
        portPeripherals, prefs, panels,
        setPeripheral, setPeripherals, setLoaded, toLoadedData, clear, applyEvent, getPref, setPref,
        removePref, onFlush, flushSaves
    }
})
