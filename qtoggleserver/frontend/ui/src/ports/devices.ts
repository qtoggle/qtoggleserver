import type {DeviceAttrs, SlaveDevice} from '@/api/types'

export type DeviceStatus = 'main' | 'online' | 'permanently-offline' | 'offline'

export interface DeviceEntry {
    name: string
    /** The display name, or the name when there is none. */
    label: string
    isMain: boolean
    online: boolean
    status: DeviceStatus
}

export const collator = new Intl.Collator(undefined, {numeric: true, sensitivity: 'base'})

/** A slave that is enabled but never polled or listened to can't come online by itself. */
export function isPermanentlyOffline(slave: SlaveDevice): boolean {
    return !slave.listen_enabled && !slave.poll_interval
}

export function slaveStatus(slave: SlaveDevice): DeviceStatus {
    if (slave.online) {
        return 'online'
    }
    // A disabled device shows as offline, like its ports.
    if (!slave.enabled) {
        return 'offline'
    }
    return isPermanentlyOffline(slave) ? 'permanently-offline' : 'offline'
}

/** The main device first, then the slaves by display name. Offline devices can be left out; the main one stays. */
export function deviceEntries(main: DeviceAttrs, slaves: SlaveDevice[], showOffline: boolean): DeviceEntry[] {
    const entries = slaves
        .map<DeviceEntry>(slave => ({
            name: slave.name,
            label: slave.attrs?.display_name || slave.name,
            isMain: false,
            online: slave.online,
            status: slaveStatus(slave)
        }))
        .filter(entry => showOffline || entry.online)
        .sort((a, b) => collator.compare(a.label, b.label))

    const mainEntry: DeviceEntry = {
        name: main.name, label: main.display_name || main.name, isMain: true, online: true, status: 'main'
    }
    return [mainEntry, ...entries]
}
