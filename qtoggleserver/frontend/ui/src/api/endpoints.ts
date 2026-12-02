import {apiCall} from './client'
import type {DashboardNode, DeviceAttrs, Port, Prefs, ServerEvent, SlaveDevice} from './types'

export function getDevice(): Promise<DeviceAttrs> {
    return apiCall({path: '/device'})
}

export function getPorts(): Promise<Port[]> {
    return apiCall({path: '/ports'})
}

export function getSlaveDevices(): Promise<SlaveDevice[]> {
    return apiCall({path: '/devices'})
}

export function getPrefs(): Promise<Prefs> {
    return apiCall({path: '/frontend/prefs'})
}

export function putPrefs(prefs: Prefs): Promise<void> {
    return apiCall({method: 'PUT', path: '/frontend/prefs', body: prefs})
}

/** The dashboard's top level groups and panels. */
export function getDashboardPanels(): Promise<DashboardNode[]> {
    return apiCall({path: '/frontend/dashboard/panels'})
}

/** Wait up to `timeout` seconds for server events. An empty list means nothing happened. */
export async function listen(timeout: number, requestTimeout: number): Promise<ServerEvent[]> {
    return await apiCall<ServerEvent[] | null>({path: '/listen', query: {timeout}, timeout: requestTimeout}) ?? []
}
