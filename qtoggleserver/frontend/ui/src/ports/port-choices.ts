import type {ComputedRef} from 'vue'
import {computed} from 'vue'

import type {DeviceAttrs, FrontendSettings, Port, SlaveDevice} from '@/api/types'
import type {ChoiceDetails} from '@/attrdefs/types'
import {config as serverConfig} from '@/config'
import {useDataStore} from '@/stores/data'

import {buildPortTree, findGroup, groupCrumbs, portGroupSettings, type PortTree} from './groups'
import {devicePorts, portSlave} from './ports'

/** A port to pick. The description has its device and groups, and is empty for top-level local ports without slaves. */
export interface PortChoice extends ChoiceDetails {
    value: string
    label: string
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
            const label = port.display_name || port.id.split('.').at(-1)!
            return {
                value: port.id,
                label,
                description: [device[0], ...groups].filter(Boolean).join(' › '),
                id: label === port.id ? undefined : port.id,
                phrase: [...new Set([...device, ...groups, label, port.id])].join(' ')
            }
        })
}

/** The known ports that pass the filter, as choices that follow all changes. */
export function usePortChoices(filter?: (port: Port) => boolean): ComputedRef<PortChoice[]> {
    const data = useDataStore()

    return computed(() => portChoices(
        Object.values(data.ports), data.slaves, data.mainDevice, serverConfig.slaves_enabled, data.settings, filter
    ))
}
