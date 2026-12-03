import type {DashboardNode} from '@/api/types'
import {strings} from '@/strings'
import {formatText} from '@/utils/format'

const M = strings.dashboard.meta

function count(n: number, text: {one: string, many: string}): string {
    return n === 1 ? text.one : formatText(text.many, {count: n})
}

/** The small line under a card's name: a panel's widgets, or the panels and groups directly in a group. */
export function nodeMeta(node: DashboardNode): string {
    if (node.type === 'panel') {
        const n = node.widgets?.length ?? 0
        return n === 0 ? M.widgets.zero : count(n, M.widgets)
    }
    const children = node.children ?? []
    const panels = children.filter(c => c.type === 'panel').length
    const groups = children.length - panels
    const parts = [panels && count(panels, M.panels), groups && count(groups, M.groups)].filter(Boolean)

    return parts.length ? parts.join(' · ') : M.emptyGroup
}
