import type {DashboardGroup, DashboardNode, DashboardPanel} from '@/api/types'

/** Where the old UI keeps the default panel's id path in the prefs. */
export const DEFAULT_PANEL_PREF = ['dashboard', 'default_panel']

const collator = new Intl.Collator(undefined, {numeric: true, sensitivity: 'base'})

/** A group's or panel's path id, as in the old UI: lowercase, with runs of other characters turned into `-`. */
export function nameToId(name: string): string {
    return name.toLowerCase().replace(/[^a-z0-9]+/g, '-')
}

export interface Resolved {
    node: DashboardNode | null
    /** The nodes from the top level down to `node`, inclusive. */
    trail: DashboardNode[]
}

/** Find the node at an id path. An empty path is the dashboard's root, which `node` null stands for. */
export function resolvePath(roots: DashboardNode[], ids: string[]): Resolved | null {
    const trail: DashboardNode[] = []
    let children = roots
    for (const id of ids) {
        const child = children.find(c => nameToId(c.name) === id)
        if (!child) {
            return null
        }
        trail.push(child)
        children = child.type === 'group' ? child.children ?? [] : []
    }

    return {node: trail.at(-1) ?? null, trail}
}

export function pathOf(trail: DashboardNode[]): string[] {
    return trail.map(node => nameToId(node.name))
}

/** Children in natural order by name, as the old UI listed them. */
export function sortedChildren(nodes: DashboardNode[]): DashboardNode[] {
    return [...nodes].sort((a, b) => collator.compare(a.name, b.name))
}

export function isGroup(node: DashboardNode | null): node is DashboardGroup {
    return node?.type === 'group'
}

export function isPanel(node: DashboardNode | null): node is DashboardPanel {
    return node?.type === 'panel'
}

/** The default panel's id path, if it still points to a panel. */
export function defaultPanelPath(roots: DashboardNode[], pref: unknown): string[] | null {
    if (!Array.isArray(pref) || !pref.every(id => typeof id === 'string')) {
        return null
    }

    return isPanel(resolvePath(roots, pref)?.node ?? null) ? pref : null
}
