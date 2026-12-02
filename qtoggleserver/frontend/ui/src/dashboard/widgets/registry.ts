import type {Component} from 'vue'

import type {DashboardWidget} from '@/api/types'

export type WidgetCategory = 'charts' | 'displays' | 'media' | 'pushButtons' | 'slidersKnobs'

export interface WidgetDefinition {
    /** The `type` stored in the panel, as in the old UI. */
    type: string
    component: Component
    category: WidgetCategory
    /** Frame and spacing, as the old `hasFrame`. */
    hasFrame?: boolean
    /** Size in cells for widgets that are not resizable and size themselves from their config. */
    size?(widget: DashboardWidget): {width: number, height: number}
}

const definitions = new Map<string, WidgetDefinition>()

export function registerWidget(definition: WidgetDefinition): void {
    definitions.set(definition.type, definition)
}

export function findWidget(type: string): WidgetDefinition | null {
    return definitions.get(type) ?? null
}

/** A widget's size in cells: from its type for fixed-size widgets, such as RadioButtons, else as stored. */
export function widgetSize(widget: DashboardWidget): {width: number, height: number} {
    return findWidget(widget.type)?.size?.(widget) ?? {width: widget.width ?? 1, height: widget.height ?? 1}
}
