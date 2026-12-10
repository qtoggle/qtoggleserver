import type {Component} from 'vue'

import type {DashboardWidget, Port} from '@/api/types'

/** In the order the widget picker shows them. */
export const CATEGORIES = ['charts', 'displays', 'media', 'pushButtons', 'slidersKnobs'] as const
export type WidgetCategory = typeof CATEGORIES[number]

export interface WidgetDefinition {
    /** The `type` stored in the panel, as in the old UI. */
    type: string
    component: Component
    category: WidgetCategory
    /** The name in the widget picker. */
    label: string
    icon: string
    /** Size in cells for widgets that are not resizable and size themselves from their config. */
    size?(widget: DashboardWidget): {width: number, height: number}
    /** Size in cells of a new widget; one cell by default. */
    newSize?: {width: number, height: number}
    /** Config of a new widget. */
    newConfig?: Record<string, unknown>
    /** Set for widgets that write port values, so their form offers a request timeout. */
    requestTimeout?: boolean
    /** The config form. Widgets without one can't be added yet. */
    form?: Component
    /** Extra props for a form shared by several widgets. */
    formProps?: Record<string, unknown>
    /** Config to take from a newly picked port, such as its unit. */
    fromPort?(port: Port): Record<string, unknown>
    /** Whether this server can show the widget, such as charts, which need history. */
    available?(): boolean
}

const definitions = new Map<string, WidgetDefinition>()

export function registerWidget(definition: WidgetDefinition): void {
    definitions.set(definition.type, definition)
}

export function findWidget(type: string): WidgetDefinition | null {
    return definitions.get(type) ?? null
}

/** The widgets that can be added on this server, by category. */
export function addableWidgets(): {category: WidgetCategory, widgets: WidgetDefinition[]}[] {
    const all = [...definitions.values()].filter(d => d.form && (d.available?.() ?? true))
    return CATEGORIES
        .map(category => ({category, widgets: all.filter(d => d.category === category)}))
        .filter(c => c.widgets.length)
}

/** A widget's size in cells: from its type for fixed-size widgets, such as RadioButtons, else as stored. */
export function widgetSize(widget: DashboardWidget): {width: number, height: number} {
    return findWidget(widget.type)?.size?.(widget) ?? {width: widget.width ?? 1, height: widget.height ?? 1}
}
