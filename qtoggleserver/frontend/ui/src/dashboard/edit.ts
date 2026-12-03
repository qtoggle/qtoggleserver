// Pure rules for editing the dashboard tree: they return changed copies and never touch the original.
import type {DashboardNode, DashboardPanel, DashboardWidget} from '@/api/types'

import {nameToId} from './tree'

export interface Rect {
    left: number
    top: number
    width: number
    height: number
}

/** A copy of the tree with the node at `path` (ids) replaced by `change`'s result, or removed when it gives null. */
export function changeNode(
    roots: DashboardNode[], path: string[], change: (node: DashboardNode) => DashboardNode | null
): DashboardNode[] {
    const [id, ...rest] = path
    return roots.flatMap((node) => {
        if (nameToId(node.name) !== id) {
            return [node]
        }
        if (!rest.length) {
            const next = change(node)
            return next ? [next] : []
        }
        return node.type === 'group' ? [{...node, children: changeNode(node.children ?? [], rest, change)}] : [node]
    })
}

/** Whether a node in the group at `parent` (ids) other than `own` already uses `name`, compared by id as paths are. */
export function nameTaken(roots: DashboardNode[], parent: string[], name: string, own?: string): boolean {
    let siblings = roots
    for (const id of parent) {
        const group = siblings.find(n => nameToId(n.name) === id)
        siblings = group?.type === 'group' ? group.children ?? [] : []
    }
    return siblings.some(n => nameToId(n.name) !== own && nameToId(n.name) === nameToId(name))
}

/** A copy of the tree with `node` added to the group at `parent`, or at the top when `parent` is empty. */
export function addNode(roots: DashboardNode[], parent: string[], node: DashboardNode): DashboardNode[] {
    if (!parent.length) {
        return [...roots, node]
    }
    return changeNode(roots, parent, g => g.type === 'group' ? {...g, children: [...g.children ?? [], node]} : g)
}

/** Every panel with its path (ids) and the names along it. */
export function allPanels(roots: DashboardNode[]): {path: string[], names: string[]}[] {
    return roots.flatMap((node) => {
        const id = nameToId(node.name)
        if (node.type === 'panel') {
            return [{path: [id], names: [node.name]}]
        }
        return allPanels(node.children ?? []).map(p => ({path: [id, ...p.path], names: [node.name, ...p.names]}))
    })
}

/** A copy of the panel with one widget replaced by `change`'s result, or removed when it gives null. */
export function changeWidget(
    panel: DashboardPanel, id: string, change: (widget: DashboardWidget) => DashboardWidget | null
): DashboardPanel {
    return {...panel, widgets: (panel.widgets ?? []).flatMap((w) => {
        if (w.id !== id) {
            return [w]
        }
        const next = change(w)
        return next ? [next] : []
    })}
}

function overlaps(a: Rect, b: Rect): boolean {
    return a.left < b.left + b.width && b.left < a.left + a.width &&
        a.top < b.top + b.height && b.top < a.top + a.height
}

/** Whether `rect` lies inside a panel of the given size without covering any of `others`. */
export function fits(rect: Rect, columns: number, rows: number, others: Rect[]): boolean {
    return rect.left >= 0 && rect.top >= 0 && rect.left + rect.width <= columns && rect.top + rect.height <= rows &&
        !others.some(o => overlaps(rect, o))
}

/** The rect after dragging by whole cells: moving keeps it inside the panel, resizing keeps at least one cell. */
export function dragRect(start: Rect, dx: number, dy: number, mode: 'move' | 'resize', columns: number,
    rows: number): Rect {
    const clamp = (v: number, min: number, max: number): number => Math.max(min, Math.min(max, v))
    if (mode === 'move') {
        return {
            ...start,
            left: clamp(start.left + dx, 0, Math.max(0, columns - start.width)),
            top: clamp(start.top + dy, 0, Math.max(0, rows - start.height))
        }
    }

    return {
        ...start,
        width: clamp(start.width + dx, 1, Math.max(1, columns - start.left)),
        height: clamp(start.height + dy, 1, Math.max(1, rows - start.top))
    }
}

/** Where a widget of `size` goes: the first free spot, else below the others. Grows the panel to hold it. */
export function findPlace(size: {width: number, height: number}, columns: number, rows: number, others: Rect[]): {
    left: number
    top: number
    columns: number
    rows: number
} {
    columns = Math.max(columns, size.width)
    for (let top = 0; top < rows; top++) {
        for (let left = 0; left < columns; left++) {
            if (fits({left, top, ...size}, columns, rows, others)) {
                return {left, top, columns, rows}
            }
        }
    }

    const top = Math.max(0, ...others.map(o => o.top + o.height))
    return {left: 0, top, columns, rows: Math.max(rows, top + size.height)}
}

function widgetIds(roots: DashboardNode[]): Set<string> {
    const ids = new Set<string>()
    const walk = (nodes: DashboardNode[]): void => nodes.forEach((node) => {
        if (node.type === 'group') {
            walk(node.children ?? [])
        }
        else {
            node.widgets?.forEach(w => ids.add(w.id))
        }
    })
    walk(roots)
    return ids
}

/** A new widget id, 8 hex digits as in the old UI, not used by any widget on the dashboard. */
export function newWidgetId(roots: DashboardNode[], random = Math.random): string {
    const taken = widgetIds(roots)
    for (;;) {
        const id = Math.floor(random() * 0x100000000).toString(16).padStart(8, '0')
        if (!taken.has(id)) {
            return id
        }
    }
}
