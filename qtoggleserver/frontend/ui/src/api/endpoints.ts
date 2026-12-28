import type {Attrdef} from '@/attrdefs/types'

import {apiCall, DEFAULT_TIMEOUT} from './client'
import type {Method, Query} from './client'
import type {
    BackupEndpointInfo, DashboardNode, DeviceAttrs, DriverProfile, DriverProfileKind, EventHandler, FirmwareInfo,
    FrontendSettings, Peripheral, Port, PortValue, Prefs, ServerEvent, SlaveDevice
} from './types'
import {roundPortValue} from './values'

export function getDevice(): Promise<DeviceAttrs> {
    return apiCall({path: '/device'})
}

/** Change attributes of the main device; the server announces it with a `device-update` event. */
export function patchDevice(attrs: Record<string, unknown>): Promise<void> {
    return apiCall({method: 'PATCH', path: '/device', body: attrs, timeout: LONG_TIMEOUT})
}

export function getPorts(): Promise<Port[]> {
    return apiCall({path: '/ports'})
}

/** Add a virtual port, on a slave device when `slave` is given. The server announces it with a `port-add` event. */
export function postPort(body: Record<string, unknown>, slave: string | null): Promise<void> {
    return apiCall({method: 'POST', path: '/ports', body, slave})
}

/**
 * One port. A slave's port goes by its full id, `<slave>.<id>`: the master answers for it, as the old UI did.
 */
export function getPort(id: string): Promise<Port> {
    return apiCall({path: `/ports/${id}`})
}

/** Change port attributes. The port is addressed as for `getPort()`; the server announces it with `port-update`. */
export function patchPort(id: string, attrs: Record<string, unknown>): Promise<void> {
    return apiCall({method: 'PATCH', path: `/ports/${id}`, body: attrs, timeout: LONG_TIMEOUT})
}

/** Remove a virtual port. On a slave, `id` is the port's id there and the call goes through the master's forwarding. */
export function deletePort(id: string, slave: string | null): Promise<void> {
    return apiCall({method: 'DELETE', path: `/ports/${id}`, slave})
}

export function getSlaveDevices(): Promise<SlaveDevice[]> {
    return apiCall({path: '/devices'})
}

/** Add a slave device. The server announces it with a `slave-device-add` event. */
export function postSlaveDevice(body: Record<string, unknown>): Promise<unknown> {
    return apiCall({method: 'POST', path: '/devices', body, timeout: LONG_TIMEOUT})
}

/** Change the master's settings for a slave; the server announces it with a `slave-device-update` event. */
export function patchSlaveDevice(name: string, body: Record<string, unknown>): Promise<void> {
    return apiCall({method: 'PATCH', path: `/devices/${encodeURIComponent(name)}`, body, timeout: LONG_TIMEOUT})
}

export function deleteSlaveDevice(name: string): Promise<void> {
    return apiCall({method: 'DELETE', path: `/devices/${encodeURIComponent(name)}`})
}

/** Change the attributes of a slave device itself, through the master's forwarding. */
export function patchSlaveDeviceAttrs(name: string, attrs: Record<string, unknown>): Promise<void> {
    return apiCall({method: 'PATCH', path: '/device', body: attrs, slave: name, timeout: LONG_TIMEOUT})
}

export interface DiscoveredDevice {
    mac_address: string
    ip_address: string
    hostname: string
    timestamp: number
    scheme: string
    port: number
    path: string
    admin_password: string
    attrs: Record<string, unknown>
}

/** Scan for new devices, waiting `timeout` seconds. The server keeps the result until `deleteDiscovered()`. */
export function getDiscovered(timeout: number): Promise<DiscoveredDevice[]> {
    return apiCall({path: '/discovered', query: {timeout}, timeout: timeout * 2})
}

/** Forget the scan result and stop the scan. */
export function deleteDiscovered(): Promise<void> {
    return apiCall({method: 'DELETE', path: '/discovered'})
}

/** Configure a discovered device; the answer holds its new address and admin password. */
export function patchDiscoveredDevice(name: string, attrs: Record<string, unknown>): Promise<DiscoveredDevice> {
    return apiCall({
        method: 'PATCH', path: `/discovered/${encodeURIComponent(name)}`, body: {attrs}, timeout: LONG_TIMEOUT
    })
}

export function getPeripherals(): Promise<Peripheral[]> {
    return apiCall({path: '/peripherals'})
}

/** A driver that users can pick, such as for a peripheral. */
export interface Driver {
    /** The path of its class. */
    driver: string
    display_name: string
    description: string | null
    /** The definition of the params, as an object, or null if the driver could not be loaded. */
    params: Attrdef | null
    /** Why the driver could not be loaded. */
    error?: string
}

/** The drivers that peripherals can use. The first call may take seconds, since the server loads all of them. */
export function getPeripheralDrivers(): Promise<Driver[]> {
    return apiCall({path: '/peripherals/drivers', timeout: LONG_TIMEOUT})
}

/** Add a peripheral; the answer is the new one, and the server announces it with a `peripheral-add` event. */
export function postPeripheral(body: Record<string, unknown>): Promise<Peripheral> {
    return apiCall({method: 'POST', path: '/peripherals', body, timeout: LONG_TIMEOUT})
}

/** Change a peripheral, which the server may rebuild under a new id; the answer is the result. */
export function patchPeripheral(id: string, body: Record<string, unknown>): Promise<Peripheral> {
    return apiCall({method: 'PATCH', path: `/peripherals/${encodeURIComponent(id)}`, body, timeout: LONG_TIMEOUT})
}

export function deletePeripheral(id: string): Promise<void> {
    return apiCall({method: 'DELETE', path: `/peripherals/${encodeURIComponent(id)}`, timeout: LONG_TIMEOUT})
}

export function getEventHandlers(): Promise<EventHandler[]> {
    return apiCall({path: '/event-handlers'})
}

/** The drivers that event handlers can use. The first call may take seconds, as for peripherals. */
export function getEventHandlerDrivers(): Promise<Driver[]> {
    return apiCall({path: '/event-handlers/drivers', timeout: LONG_TIMEOUT})
}

/** Add an event handler; the server also announces it, as it does with changes. */
export function postEventHandler(body: Record<string, unknown>): Promise<EventHandler> {
    return apiCall({method: 'POST', path: '/event-handlers', body, timeout: LONG_TIMEOUT})
}

/** Change an event handler. The server first lets it finish with the events that it is working on. */
export function patchEventHandler(id: string, body: Record<string, unknown>): Promise<EventHandler> {
    return apiCall({
        method: 'PATCH', path: `/event-handlers/${encodeURIComponent(id)}`, body, timeout: LONG_TIMEOUT
    })
}

export function deleteEventHandler(id: string): Promise<void> {
    return apiCall({method: 'DELETE', path: `/event-handlers/${encodeURIComponent(id)}`, timeout: LONG_TIMEOUT})
}

/** Let an event handler handle a made-up event. Nothing else gets it, and what it is about stays the same. */
export function postEventHandlerTest(id: string, type: string, params: Record<string, unknown>): Promise<void> {
    return apiCall({
        method: 'POST', path: `/event-handlers/${encodeURIComponent(id)}/test`, body: {type, params},
        timeout: LONG_TIMEOUT
    })
}

export function getDriverProfiles(kind: DriverProfileKind): Promise<DriverProfile[]> {
    return apiCall({path: `/${kind}-profiles`})
}

/** Add a profile; the server also announces it, as it does with changes. */
export function postDriverProfile(kind: DriverProfileKind, body: Record<string, unknown>): Promise<DriverProfile> {
    return apiCall({method: 'POST', path: `/${kind}-profiles`, body, timeout: LONG_TIMEOUT})
}

/** Change a profile. The answer comes after the server rebuilds all that uses it. */
export function patchDriverProfile(
    kind: DriverProfileKind, id: string, body: Record<string, unknown>
): Promise<DriverProfile> {
    return apiCall({
        method: 'PATCH', path: `/${kind}-profiles/${encodeURIComponent(id)}`, body, timeout: LONG_TIMEOUT
    })
}

export function deleteDriverProfile(kind: DriverProfileKind, id: string): Promise<void> {
    return apiCall({method: 'DELETE', path: `/${kind}-profiles/${encodeURIComponent(id)}`, timeout: LONG_TIMEOUT})
}

/** The ids of what uses no profile, but has the same values as this one. */
export function getMatchingInstances(kind: DriverProfileKind, id: string): Promise<string[]> {
    return apiCall({path: `/${kind}-profiles/${encodeURIComponent(id)}/matching-instances`})
}

/** Make some of what matches a profile use it, instead of its own values. */
export function postMatchingInstances(kind: DriverProfileKind, id: string, instances: string[]): Promise<void> {
    return apiCall({
        method: 'POST', path: `/${kind}-profiles/${encodeURIComponent(id)}/matching-instances`, body: instances,
        timeout: LONG_TIMEOUT
    })
}

export function getPrefs(): Promise<Prefs> {
    return apiCall({path: '/frontend/prefs'})
}

export function putPrefs(prefs: Prefs): Promise<void> {
    return apiCall({method: 'PUT', path: '/frontend/prefs', body: prefs})
}

export function getFrontendSettings(): Promise<FrontendSettings> {
    return apiCall({path: '/frontend/settings'})
}

/** Replaces all settings; the server tells other sessions with a `frontend-settings-update` event. */
export function putFrontendSettings(settings: FrontendSettings): Promise<void> {
    return apiCall({method: 'PUT', path: '/frontend/settings', body: settings})
}

/** Seconds to wait for slow calls, as the old UI's `LONG_SERVER_TIMEOUT`. */
const LONG_TIMEOUT = 60

/** Write a port's value. With `confirmTimeout`, the server waits up to that many seconds for it to take effect. */
export function patchPortValue(id: string, value: PortValue, confirmTimeout?: number): Promise<void> {
    return apiCall({
        method: 'PATCH',
        path: `/ports/${id}/value`,
        body: roundPortValue(value),
        query: confirmTimeout == null ? undefined : {timeout: confirmTimeout},
        // Wait at least as long as the server may, plus a margin.
        timeout: Math.max(LONG_TIMEOUT, (confirmTimeout ?? 0) + DEFAULT_TIMEOUT)
    })
}

/** Play `values` on a port, waiting `delays` milliseconds after each; `repeat` 0 means forever. */
export function patchPortSequence(id: string, values: PortValue[], delays: number[], repeat: number): Promise<void> {
    return apiCall({method: 'PATCH', path: `/ports/${id}/sequence`, body: {values, delays, repeat}})
}

export interface HistorySample {
    timestamp: number
    value: PortValue
}

/** Up to `limit` (at most 10000) samples between `from` and `to`, in milliseconds, oldest first. */
export function getPortHistory(id: string, from: number, to: number, limit: number): Promise<HistorySample[]> {
    return apiCall({path: `/ports/${id}/history`, query: {from, to, limit}, timeout: LONG_TIMEOUT})
}

/** The last value at or before each of the given times, in milliseconds. */
export function getPortHistoryAt(id: string, timestamps: number[]): Promise<(HistorySample | null)[]> {
    return apiCall({path: `/ports/${id}/history`, query: {timestamps: timestamps.join(',')}, timeout: LONG_TIMEOUT})
}

/** Replaces the whole dashboard; the server tells other sessions with a `dashboard-update` event. */
export function putDashboardPanels(panels: DashboardNode[]): Promise<void> {
    return apiCall({method: 'PUT', path: '/frontend/dashboard/panels', body: panels})
}

/** The dashboard's top level groups and panels. */
export function getDashboardPanels(): Promise<DashboardNode[]> {
    return apiCall({path: '/frontend/dashboard/panels'})
}

/** Wait up to `timeout` seconds for server events. An empty list means nothing happened. */
export async function listen(timeout: number, requestTimeout: number): Promise<ServerEvent[]> {
    return await apiCall<ServerEvent[] | null>({path: '/listen', query: {timeout}, timeout: requestTimeout}) ?? []
}

/** Seconds to wait for a backup or a restore request, as the old UI did. */
const BACKUP_TIMEOUT = 2 * 60
const RESTORE_TIMEOUT = 5 * 60

/** A slave is asked even when the master thinks it is offline or disabled, as the old UI did for firmware. */
const OVERRIDE_SLAVE_STATE = {override_offline: true, override_disabled: true}

/** Reboot a device, or reset it to factory defaults. The device goes away a couple of seconds later. */
export function postReset(factory: boolean, slave: string | null): Promise<void> {
    return apiCall({method: 'POST', path: '/reset', body: factory ? {factory: true} : {}, slave})
}

export function getFirmware(slave: string | null): Promise<FirmwareInfo> {
    return apiCall({
        path: '/firmware', query: slave ? OVERRIDE_SLAVE_STATE : undefined, timeout: LONG_TIMEOUT, slave
    })
}

/** Start a firmware update to a version or from a URL. */
export function patchFirmware(params: {version?: string, url?: string}, slave: string | null): Promise<void> {
    return apiCall({
        method: 'PATCH', path: '/firmware', body: params, query: slave ? OVERRIDE_SLAVE_STATE : undefined,
        timeout: LONG_TIMEOUT, slave
    })
}

export function getBackupEndpoints(slave: string | null): Promise<BackupEndpointInfo[]> {
    return apiCall({path: '/backup/endpoints', slave})
}

/** Read the data of one backup endpoint. */
export function readBackupData(
    method: Method, path: string, query: Query | undefined, slave: string | null
): Promise<unknown> {
    return apiCall({method, path, query, timeout: BACKUP_TIMEOUT, slave})
}

/** Write the data of one backup endpoint. */
export function writeBackupData(method: Method, path: string, body: unknown, slave: string | null): Promise<void> {
    return apiCall({method, path, body, timeout: RESTORE_TIMEOUT, slave})
}
