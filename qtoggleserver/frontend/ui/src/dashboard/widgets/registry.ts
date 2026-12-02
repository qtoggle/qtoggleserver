import type {Component} from 'vue'

export type WidgetCategory = 'charts' | 'displays' | 'media' | 'pushButtons' | 'slidersKnobs'

export interface WidgetDefinition {
    /** The `type` stored in the panel, as in the old UI. */
    type: string
    component: Component
    category: WidgetCategory
    /** Frame and spacing, as the old `hasFrame`. */
    hasFrame?: boolean
}

const definitions = new Map<string, WidgetDefinition>()

export function registerWidget(definition: WidgetDefinition): void {
    definitions.set(definition.type, definition)
}

export function findWidget(type: string): WidgetDefinition | null {
    return definitions.get(type) ?? null
}
