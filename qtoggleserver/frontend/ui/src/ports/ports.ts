import type {DeviceAttrs, Port, SlaveDevice} from '@/api/types'

import {collator, isPermanentlyOffline} from './devices'

export type PortStatus = 'online' | 'permanently-offline' | 'offline' | 'disabled'

/** The slave a port id belongs to: the name before the first dot, as device names have no dots. */
export function portSlave(portId: string, slaves: Record<string, SlaveDevice>): SlaveDevice | null {
    const dot = portId.indexOf('.')
    return dot < 0 ? null : slaves[portId.slice(0, dot)] ?? null
}

/** The ports of the main device (`slave` null) or of one slave. */
export function devicePorts(ports: Port[], slaves: Record<string, SlaveDevice>, slave: SlaveDevice | null): Port[] {
    return ports.filter(port => (portSlave(port.id, slaves)?.name ?? null) === (slave?.name ?? null))
}

/** A port's id on its own device, without the slave name prefix. */
export function localId(portId: string, slave: SlaveDevice | null): string {
    return slave ? portId.slice(slave.name.length + 1) : portId
}

/** The page of a port, given its full id and the main device's name. */
export function portPath(portId: string, slaves: Record<string, SlaveDevice>, mainName: string): string {
    const slave = portSlave(portId, slaves)
    return `/ports/${encodeURIComponent(slave?.name ?? mainName)}/${encodeURIComponent(localId(portId, slave))}`
}

export function portStatus(port: Port, slave: SlaveDevice | null): PortStatus {
    if (!port.enabled) {
        return 'disabled'
    }
    // A missing `online` means online too.
    if (port.online !== false) {
        return 'online'
    }
    return slave && isPermanentlyOffline(slave) ? 'permanently-offline' : 'offline'
}

export interface PortEntry {
    id: string
    /** The display name, or the local id when there is none. */
    label: string
    /** The local id, only when there is a display name. */
    subLabel: string | null
    status: PortStatus
    writable: boolean
    virtual: boolean
}

export function portEntry(port: Port, slave: SlaveDevice | null): PortEntry {
    const id = localId(port.id, slave)
    return {
        id: port.id,
        label: port.display_name || id,
        subLabel: port.display_name ? id : null,
        status: portStatus(port, slave),
        writable: !!port.writable,
        virtual: !!port.virtual
    }
}

/** Naturally sorted by label, then by id for equal labels. */
export function sortEntries(entries: PortEntry[]): PortEntry[] {
    return [...entries].sort((a, b) => collator.compare(a.label, b.label) || collator.compare(a.id, b.id))
}

/** Whether the device can take another virtual port; `devicePortList` holds only that device's ports. */
export function canAddVirtualPort(main: DeviceAttrs, slave: SlaveDevice | null, devicePortList: Port[]): boolean {
    const used = devicePortList.filter(port => port.virtual).length
    if (slave) {
        return slave.online && (slave.attrs?.virtual_ports || 0) > used
    }
    return (main.virtual_ports || 0) > used
}
