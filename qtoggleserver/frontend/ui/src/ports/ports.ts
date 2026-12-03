import type {DeviceAttrs, Port, PortValue, SlaveDevice} from '@/api/types'
import {roundPortValue} from '@/api/values'
import {strings} from '@/strings'
import {formatText} from '@/utils/format'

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
    type: Port['type']
    value: PortValue
    /** The value for display: On or Off, or a number with its unit; a dash when there is none. */
    valueText: string
    writable: boolean
    virtual: boolean
}

export function formatPortValue(port: Pick<Port, 'type' | 'value' | 'unit' | 'choices'>): string {
    const {value} = port
    if (value == null) {
        return '—'
    }
    if (port.type === 'boolean') {
        return value ? strings.dashboard.on : strings.dashboard.off
    }
    const choice = port.choices?.find(c => c.value === value)
    if (choice) {
        return choice.display_name
    }

    return `${roundPortValue(Number(value))}${port.unit ? ` ${port.unit}` : ''}`
}

export function portEntry(port: Port, slave: SlaveDevice | null): PortEntry {
    const id = localId(port.id, slave)
    return {
        id: port.id,
        label: port.display_name || id,
        subLabel: port.display_name ? id : null,
        status: portStatus(port, slave),
        type: port.type,
        value: port.value,
        valueText: formatPortValue(port),
        writable: !!port.writable,
        virtual: !!port.virtual
    }
}

export type PortSortKey = 'status' | 'label' | 'value' | 'type'

const STATUS_ORDER: PortStatus[] = ['online', 'offline', 'permanently-offline', 'disabled']

function compareByKey(a: PortEntry, b: PortEntry, key: PortSortKey): number {
    switch (key) {
        case 'status':
            return STATUS_ORDER.indexOf(a.status) - STATUS_ORDER.indexOf(b.status)
        case 'type':
            return collator.compare(a.type, b.type)
        case 'value': {
            // Entries without a value go last, whichever way it sorts.
            if (a.value == null || b.value == null) {
                return 0
            }
            return Number(a.value) - Number(b.value)
        }
        default:
            return collator.compare(a.label, b.label)
    }
}

/** Sorted by `key`; ties go by label, then id. Entries without a value stay last when sorting by value. */
export function sortEntries(entries: PortEntry[], key: PortSortKey = 'label', descending = false): PortEntry[] {
    const sign = descending ? -1 : 1
    return [...entries].sort((a, b) => {
        if (key === 'value' && (a.value == null) !== (b.value == null)) {
            return a.value == null ? 1 : -1
        }
        return sign * compareByKey(a, b, key) || collator.compare(a.label, b.label) || collator.compare(a.id, b.id)
    })
}

/** How many ports each device has, by device name; ports of unknown slaves count for the main device. */
export function portCounts(
    ports: Port[], slaves: Record<string, SlaveDevice>, mainName: string
): Record<string, number> {
    const counts: Record<string, number> = {}
    for (const port of ports) {
        const name = portSlave(port.id, slaves)?.name ?? mainName
        counts[name] = (counts[name] ?? 0) + 1
    }

    return counts
}

/** Whether the device can take another virtual port; `devicePortList` holds only that device's ports. */
export function canAddVirtualPort(main: DeviceAttrs, slave: SlaveDevice | null, devicePortList: Port[]): boolean {
    const used = devicePortList.filter(port => port.virtual).length
    if (slave) {
        return slave.online && (slave.attrs?.virtual_ports || 0) > used
    }
    return (main.virtual_ports || 0) > used
}

export function portCountText(count: number): string {
    return count === 1 ? strings.ports.portCount.one : formatText(strings.ports.portCount.many, {count})
}
