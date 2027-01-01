import type {FrontendSettings, Port} from '@/api/types'
import {capitalizeWords} from '@/utils/format'

/** A part of a port list, made from the dots in port ids. */
export interface PortGroup {
    /** The full id prefix, without the trailing dot, such as `hub.alarm.area1`; empty for a list without a prefix. */
    key: string
    /** The part of the prefix after the parent's, such as `area1`; `alarm.area1` when merged into one group. */
    relative: string
    parent: PortGroup | null
    groups: PortGroup[]
    /** The ports right inside this group, without those of subgroups. */
    ports: Port[]
    /** The port whose id equals this group's prefix, shown first inside it. */
    own: Port | null
    /** All ports in this group and its subgroups. */
    portCount: number
}

export interface PortTree {
    root: PortGroup
    byKey: Map<string, PortGroup>
}

/** What can be set for each group, in the shared settings. */
export interface PortGroupSettings {
    display_name?: string
}

const SETTINGS_KEY = 'port_groups'

interface Node {
    children: Map<string, Node>
    ports: Map<string, Port>
}

function newNode(): Node {
    return {children: new Map(), ports: new Map()}
}

/**
 * Split ports into groups at the dots of their ids, after `rootPrefix` (such as a slave's name) is taken off.
 * A group with a single subgroup and no ports of its own merges with it.
 */
export function buildPortTree(ports: Port[], rootPrefix = ''): PortTree {
    const start = rootPrefix ? `${rootPrefix}.` : ''
    const top = newNode()
    const outside: Port[] = []
    for (const port of ports) {
        if (!port.id.startsWith(start)) {
            outside.push(port)
            continue
        }
        const segments = port.id.slice(start.length).split('.')
        let node = top
        for (const segment of segments.slice(0, -1)) {
            let child = node.children.get(segment)
            if (!child) {
                child = newNode()
                node.children.set(segment, child)
            }
            node = child
        }
        node.ports.set(segments.at(-1)!, port)
    }

    const byKey = new Map<string, PortGroup>()
    const root = makeGroup(top, rootPrefix, '', null, byKey)
    // Ports that don't start with the prefix can't be split the same way, so they stay at the top.
    root.ports.push(...outside)
    root.portCount += outside.length

    return {root, byKey}
}

function makeGroup(node: Node, key: string, relative: string, parent: PortGroup | null,
    byKey: Map<string, PortGroup>, own: Port | null = null): PortGroup {
    // Merge chains of groups that only hold a single subgroup; the top group stays, as it is the list itself.
    while (parent && !own && node.children.size === 1) {
        const [segment, child] = node.children.entries().next().value!
        // The subgroup's own port doesn't count, as it goes inside the subgroup.
        const childOwn = node.ports.get(segment) ?? null
        if (node.ports.size > (childOwn ? 1 : 0)) {
            break
        }
        own = childOwn
        node = child
        key = `${key}.${segment}`
        relative = `${relative}.${segment}`
    }

    const group: PortGroup = {key, relative, parent, groups: [], ports: [], own, portCount: own ? 1 : 0}
    byKey.set(key, group)
    for (const [segment, child] of node.children) {
        const childKey = key ? `${key}.${segment}` : segment
        // A port with the same id as a group goes inside that group.
        const childOwn = node.ports.get(segment) ?? null
        const sub = makeGroup(child, childKey, segment, group, byKey, childOwn)
        group.groups.push(sub)
        group.portCount += sub.portCount
    }
    for (const [segment, port] of node.ports) {
        if (!node.children.has(segment)) {
            group.ports.push(port)
            group.portCount++
        }
    }

    return group
}

/** How many ports that pass `isShown` each group holds, with its subgroups, by key. */
export function countShown(group: PortGroup, isShown: (port: Port) => boolean,
    counts = new Map<string, number>()): Map<string, number> {
    let count = (group.own && isShown(group.own) ? 1 : 0) + group.ports.filter(isShown).length
    for (const sub of group.groups) {
        countShown(sub, isShown, counts)
        count += counts.get(sub.key)!
    }
    counts.set(group.key, count)

    return counts
}

/** The group with `key`, or the closest one above it when it's gone, as a file browser does. */
export function findGroup(tree: PortTree, key: string | null | undefined): PortGroup {
    let k = key ?? ''
    for (;;) {
        const group = tree.byKey.get(k)
        if (group) {
            return group
        }
        const dot = k.lastIndexOf('.')
        if (dot < 0) {
            return tree.root
        }
        k = k.slice(0, dot)
    }
}

/** The new key of a group whose ports were renamed, given the new ids of ports by old id; empty for no group at all. */
export function renamedGroup(key: string, renamedPorts: Record<string, string>): string | undefined {
    for (const [oldId, newId] of Object.entries(renamedPorts)) {
        const rest = oldId.slice(key.length)
        if (oldId.startsWith(`${key}.`) && `.${newId}`.endsWith(rest)) {
            return newId.slice(0, -rest.length)
        }
    }

    return undefined
}

/** `start` and every group below it, each with the groups between them, for a search through all of them. */
export function groupsBelow(start: PortGroup): {group: PortGroup, trail: PortGroup[]}[] {
    const result: {group: PortGroup, trail: PortGroup[]}[] = []
    function visit(group: PortGroup, trail: PortGroup[]): void {
        result.push({group, trail})
        const next = group === start ? [] : [...trail, group]
        group.groups.forEach(sub => visit(sub, next))
    }
    visit(start, [])

    return result
}

/** The groups from the top of the list down to `group`, both included. */
export function groupPath(group: PortGroup): PortGroup[] {
    const path: PortGroup[] = []
    for (let g: PortGroup | null = group; g; g = g.parent) {
        path.unshift(g)
    }

    return path
}

/** The groups below the top of the list down to `group`, with their names, as the breadcrumbs show them. */
export function groupCrumbs(
    group: PortGroup, settings: Record<string, PortGroupSettings>
): {key: string, label: string}[] {
    return groupPath(group).slice(1).map(g => ({key: g.key, label: groupName(g, settings)}))
}

/** The name made from the group's prefix: `bedroom_light` gives "Bedroom Light". */
export function groupDefaultName(group: PortGroup): string {
    const words = group.relative.split(/[._-]+/).filter(Boolean)
    return words.length ? capitalizeWords(words.join(' ')) : group.relative
}

/** The settings of all groups, by key. */
export function portGroupSettings(settings: FrontendSettings): Record<string, PortGroupSettings> {
    const groups = settings[SETTINGS_KEY]
    return groups && typeof groups === 'object' ? groups as Record<string, PortGroupSettings> : {}
}

/** The name admin gave the group, or the one made from its prefix. */
export function groupName(group: PortGroup, settings: Record<string, PortGroupSettings>): string {
    const name = settings[group.key]?.display_name
    return typeof name === 'string' && name.trim() ? name : groupDefaultName(group)
}

/** Where a group's setting is kept, for `getSetting()` and `saveSetting()`. */
export function groupSettingPath(key: string, name: keyof PortGroupSettings): string[] {
    return [SETTINGS_KEY, key, name]
}

/**
 * The setting to save for a new group name: blank goes back to the default, and drops the group's settings when
 * nothing else is left in them.
 */
export function groupNameChange(settings: Record<string, PortGroupSettings>, key: string, name: string):
{path: string[], value: unknown} {
    const trimmed = name.trim()
    if (trimmed) {
        return {path: groupSettingPath(key, 'display_name'), value: trimmed}
    }
    const others = Object.keys(settings[key] ?? {}).filter(field => field !== 'display_name')
    return others.length
        ? {path: groupSettingPath(key, 'display_name'), value: undefined}
        : {path: [SETTINGS_KEY, key], value: undefined}
}
