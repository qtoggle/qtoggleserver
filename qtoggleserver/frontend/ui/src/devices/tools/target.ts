import type {DeviceAttrs, SlaveDevice} from '@/api/types'

/** The device a tool works on: the main device, or a slave reached through the master. */
export interface ToolsTarget {
    name: string
    displayName: string
    flags: string[]
    slave: boolean
}

export function mainTarget(device: DeviceAttrs): ToolsTarget {
    return {
        name: device.name,
        displayName: device.display_name || device.name,
        flags: device.flags ?? [],
        slave: false
    }
}

export function slaveTarget(slave: SlaveDevice): ToolsTarget {
    const attrs: Partial<DeviceAttrs> = slave.attrs ?? {}

    return {
        name: slave.name,
        displayName: attrs.display_name || slave.name,
        flags: attrs.flags ?? [],
        slave: true
    }
}

/** The name to send a request through, or null for the main device. */
export const slaveOf = (target: Pick<ToolsTarget, 'name' | 'slave'>): string | null => target.slave ? target.name : null
