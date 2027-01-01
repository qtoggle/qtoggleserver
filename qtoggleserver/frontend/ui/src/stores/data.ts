import {defineStore} from 'pinia'
import {computed, ref, toRaw} from 'vue'

import {sessionId} from '@/api/client'
import {putDashboardPanels, putFrontendSettings, putPrefs} from '@/api/endpoints'
import type {
    DashboardNode, DeviceAttrs, DriverProfile, DriverProfileKind, EventHandler, FrontendSettings, Peripheral, Port,
    Prefs, ServerEvent, SlaveDevice
} from '@/api/types'
import {peripheralsByPort} from '@/peripherals/peripherals'
import {optionsPath} from '@/ports/history'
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

type Tree = Record<string, unknown>

/** The value at `path` in `root`, or undefined when any part of the path is missing. */
function valueAt(root: Tree, path: string[]): unknown {
    let node: unknown = root
    for (const key of path) {
        node = node && typeof node === 'object' ? (node as Tree)[key] : undefined
    }

    return node
}

/** A copy of `root` with `value` at `path`, making objects on the way; undefined removes it. */
function withValueAt(root: Tree, path: string[], value: unknown): Tree {
    const copy = structuredClone(toRaw(root))
    let node = copy
    for (const key of path.slice(0, -1)) {
        const child = node[key]
        node[key] = child && typeof child === 'object' && !Array.isArray(child) ? child : {}
        node = node[key] as Tree
    }
    if (value === undefined) {
        delete node[path.at(-1)!]
    }
    else {
        // What was read from a store is reactive, and a later copy of `root` would fail on it
        node[path.at(-1)!] = toRaw(value)
    }

    return copy
}

/** A copy of `root` without what is at `path`, nor the parents that this leaves empty. */
function withoutValueAt(root: Tree, path: string[]): Tree {
    const copy = withValueAt(root, path, undefined)
    const parent = path.slice(0, -1)
    const value = valueAt(copy, parent)

    return parent.length && value && !Object.keys(value).length ? withoutValueAt(copy, parent) : copy
}

export interface LoadedData {
    mainDevice: DeviceAttrs | null
    ports: Port[]
    slaves: SlaveDevice[]
    peripherals: Peripheral[]
    eventHandlers?: EventHandler[]
    driverProfiles?: Record<DriverProfileKind, DriverProfile[]>
    prefs: Prefs
    panels: DashboardNode[]
    settings: FrontendSettings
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
    /** The new ids of ports renamed since the app was opened, by old id, so that their open pages can follow them. */
    const renamedPorts = ref<Record<string, string>>({})
    /** The same for slaves, by old name, and for peripherals, by old id. */
    const renamedSlaves = ref<Record<string, string>>({})
    const renamedPeripherals = ref<Record<string, string>>({})
    /** Only loaded for admins, when slaves are enabled. */
    const slaves = ref<Record<string, SlaveDevice>>({})
    /** Only loaded for admins. */
    const peripherals = ref<Record<string, Peripheral>>({})
    /** The peripheral of each port that has one, by port id; empty for non-admins. */
    const portPeripherals = computed(() => peripheralsByPort(Object.values(peripherals.value)))
    /** Only loaded for admins. */
    const eventHandlers = ref<Record<string, EventHandler>>({})
    /** Only loaded for admins. */
    const driverProfiles = ref<Record<DriverProfileKind, Record<string, DriverProfile>>>({
        'peripheral': {}, 'event-handler': {}
    })
    const prefs = ref<Prefs>({})
    /** Counts dashboard changes made by other clients, so edits in progress can be dropped. */
    const externalDashboardChanges = ref(0)
    /** The dashboard's top level groups and panels. */
    const panels = ref<DashboardNode[]>([])
    /** Shared by all users; only admin changes them. */
    const settings = ref<FrontendSettings>({})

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
        reconcile(eventHandlers.value, data.eventHandlers ?? [], handler => handler.id)
        setDriverProfiles('peripheral', data.driverProfiles?.peripheral ?? [])
        setDriverProfiles('event-handler', data.driverProfiles?.['event-handler'] ?? [])
        if (!deepEqual(toRaw(prefs.value), data.prefs)) {
            prefs.value = data.prefs
        }
        if (!deepEqual(toRaw(panels.value), data.panels)) {
            panels.value = data.panels
        }
        if (!deepEqual(toRaw(settings.value), data.settings)) {
            settings.value = data.settings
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
            eventHandlers: Object.values(toRaw(eventHandlers.value)),
            driverProfiles: {
                'peripheral': Object.values(toRaw(driverProfiles.value.peripheral)),
                'event-handler': Object.values(toRaw(driverProfiles.value['event-handler']))
            },
            prefs: toRaw(prefs.value),
            panels: toRaw(panels.value),
            settings: toRaw(settings.value)
        }
    }

    function clear(): void {
        loaded.value = false
        fromServer.value = false
        mainDevice.value = null
        ports.value = {}
        renamedPorts.value = {}
        renamedSlaves.value = {}
        renamedPeripherals.value = {}
        slaves.value = {}
        peripherals.value = {}
        eventHandlers.value = {}
        driverProfiles.value = {'peripheral': {}, 'event-handler': {}}
        prefs.value = {}
        panels.value = []
        settings.value = {}
    }

    function setRenamed(renamed: Record<string, string>, oldId: string, newId: string): void {
        renamed[oldId] = newId
        delete renamed[newId]
    }

    function renamePort(id: string, newId: string): void {
        const port = ports.value[id]
        if (port) {
            delete ports.value[id]
            ports.value[newId] ??= {...port, id: newId}
        }
        setRenamed(renamedPorts.value, id, newId)

        // The server has moved these, too. Prefs are saved as a whole, so old ones would undo that.
        const options = getPref(optionsPath(id))
        if (options !== undefined) {
            const others = withoutValueAt(prefs.value, optionsPath(id))
            prefs.value = withValueAt(others, optionsPath(newId), options)
        }
    }

    /** Also renames its ports, so that none of them is without its slave until their own events come. */
    function renameSlave(name: string, newName: string): void {
        delete slaves.value[name]
        setRenamed(renamedSlaves.value, name, newName)
        for (const id of Object.keys(ports.value).filter(id => id.startsWith(`${name}.`))) {
            renamePort(id, `${newName}${id.slice(name.length)}`)
        }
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
                delete renamedPorts.value[event.params.id]
                break
            case 'port-remove':
                delete ports.value[event.params.id]
                break
            case 'port-rename':
                renamePort(event.params.id, event.params.new_id)
                break
            case 'device-update':
                mainDevice.value = event.params
                break
            case 'slave-device-add': {
                const {old_name: oldName, ...slave} = event.params
                slaves.value[slave.name] = slave as SlaveDevice
                delete renamedSlaves.value[slave.name]
                if (oldName) {
                    renameSlave(oldName, slave.name)
                }
                break
            }
            case 'slave-device-update':
                slaves.value[event.params.name] = event.params
                break
            case 'slave-device-remove':
                delete slaves.value[event.params.name]
                break
            case 'peripheral-add':
                setPeripheral(event.params)
                break
            case 'peripheral-update': {
                const {old_id: oldId, ...peripheral} = event.params
                setPeripheral(peripheral, oldId)
                break
            }
            case 'peripheral-remove':
                delete peripherals.value[event.params.id]
                break
            case 'event-handler-add':
            case 'event-handler-update':
                eventHandlers.value[event.params.id] = event.params
                break
            case 'event-handler-remove':
                delete eventHandlers.value[event.params.id]
                break
            case 'peripheral-profile-add':
            case 'peripheral-profile-update':
                setDriverProfile('peripheral', event.params)
                break
            case 'peripheral-profile-remove':
                delete driverProfiles.value.peripheral[event.params.id]
                break
            case 'event-handler-profile-add':
            case 'event-handler-profile-update':
                setDriverProfile('event-handler', event.params)
                break
            case 'event-handler-profile-remove':
                delete driverProfiles.value['event-handler'][event.params.id]
                break
            case 'dashboard-update':
                panels.value = event.params.panels
                if (event.session_id !== sessionId) {
                    externalDashboardChanges.value++
                }
                break
            case 'frontend-settings-update':
                settings.value = event.params.settings
                break
        }
    }

    /** Put in what the server answered to a change, ahead of its event; `replacedId` is the id it had before. */
    function setPeripheral(peripheral: Peripheral, replacedId?: string): void {
        peripherals.value[peripheral.id] = peripheral
        delete renamedPeripherals.value[peripheral.id]
        if (replacedId && replacedId !== peripheral.id) {
            delete peripherals.value[replacedId]
            setRenamed(renamedPeripherals.value, replacedId, peripheral.id)
        }
    }

    /** Replace all peripherals with a fresh list. */
    function setPeripherals(items: Peripheral[]): void {
        reconcile(peripherals.value, items, peripheral => peripheral.id)
    }

    /** Put in what the server answered to a change, ahead of its event. */
    function setEventHandler(handler: EventHandler): void {
        eventHandlers.value[handler.id] = handler
    }

    /** Replace all event handlers with a fresh list. */
    function setEventHandlers(items: EventHandler[]): void {
        reconcile(eventHandlers.value, items, handler => handler.id)
    }

    /** Put in what the server answered to a change, ahead of its event. */
    function setDriverProfile(kind: DriverProfileKind, profile: DriverProfile): void {
        driverProfiles.value[kind][profile.id] = profile
    }

    /** Replace all profiles of a kind with a fresh list. */
    function setDriverProfiles(kind: DriverProfileKind, items: DriverProfile[]): void {
        reconcile(driverProfiles.value[kind], items, profile => profile.id)
    }

    /** Read a pref by path, as in the old UI's `dashboard.default_panel`. */
    function getPref(path: string[]): unknown {
        return valueAt(prefs.value, path)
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
        prefs.value = withValueAt(prefs.value, path, value)
        prefsSaver.call()
    }

    /** Remove a pref by path, keeping all others, and save soon. Nothing happens if it is not there. */
    function removePref(path: string[]): void {
        if (getPref(path) !== undefined) {
            setPref(path, undefined)
        }
    }

    /** Read a shared setting by path. */
    function getSetting(path: string[]): unknown {
        return valueAt(settings.value, path)
    }

    let settingsSaving: Promise<unknown> = Promise.resolve()

    /**
     * Set a shared setting by path, or remove it with undefined, and save it at once, one save at a time.
     * A failed save puts the old settings back.
     */
    async function saveSetting(path: string[], value: unknown): Promise<void> {
        if (value === undefined && getSetting(path) === undefined) {
            return
        }
        const previous = settings.value
        const next = withValueAt(previous, path, value)
        settings.value = next
        const saving = counted(settingsSaving.then(() => putFrontendSettings(next)))
        settingsSaving = saving.catch(() => undefined)
        try {
            await saving
        }
        catch (e) {
            if (toRaw(settings.value) === next) {
                settings.value = previous
            }
            throw e
        }
    }

    return {
        loaded, fromServer, loadCount, externalDashboardChanges, savePanels, mainDevice, ports, renamedPorts,
        renamedSlaves, renamedPeripherals, slaves, peripherals, portPeripherals, eventHandlers, driverProfiles,
        prefs, panels, settings,
        setPeripheral, setPeripherals, setEventHandler, setEventHandlers, setDriverProfile, setDriverProfiles,
        setLoaded, toLoadedData, clear, applyEvent,
        getPref, setPref, removePref, getSetting, saveSetting, onFlush, flushSaves
    }
})
