import type {DeviceAttrs, FrontendSettings, Port, SlaveDevice} from '@/api/types'
import {buildPortTree, findGroup, groupCrumbs, portGroupSettings, type PortTree} from '@/ports/groups'
import {devicePorts, portSlave} from '@/ports/ports'

export interface PortChoice {
    value: string
    label: string
    /** The device and groups of the port, shown under its name; empty for top-level local ports without slaves. */
    device: string
    /** Searched text: the device, the group names, the port name, then the id parts. */
    phrase: string
}

/** The ports a port field offers, sorted by id, which already groups them by device. Internal ports are left out. */
export function portChoices(
    ports: Port[], slaves: Record<string, SlaveDevice>, mainDevice: DeviceAttrs | null, slavesEnabled: boolean,
    settings: FrontendSettings, filter: (port: Port) => boolean = () => true
): PortChoice[] {
    const groupSettings = portGroupSettings(settings)
    // The groups come from all of a device's ports, as on the Ports page, so the names match.
    const trees = new Map<string, PortTree>()
    const treeOf = (slave: SlaveDevice | null): PortTree => {
        const key = slave?.name ?? ''
        let tree = trees.get(key)
        if (!tree) {
            tree = buildPortTree(devicePorts(ports, slaves, slave), slave?.name)
            trees.set(key, tree)
        }
        return tree
    }

    return ports
        .filter(port => !port.internal && filter(port))
        .sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
        .map((port) => {
            const slave = portSlave(port.id, slaves)
            const device = slave
                ? [slave.attrs.display_name || slave.name, slave.name]
                : slavesEnabled && mainDevice ? [mainDevice.display_name || mainDevice.name, mainDevice.name] : []
            const groups = groupCrumbs(findGroup(treeOf(slave), port.id), groupSettings).map(g => g.label)
            const parts = port.id.split('.')
            const label = port.display_name || parts.at(-1)!
            const phrase = [...new Set([...device, ...groups, label, ...parts])].join(' ')
            return {value: port.id, label, device: [device[0], ...groups].filter(Boolean).join(' › '), phrase}
        })
}
