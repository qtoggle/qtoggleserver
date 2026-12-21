import {strings} from '@/strings'
import {capitalizeWords, formatText} from '@/utils/format'

import type {ApiAttrdef, Attrdef, Attrdefs, OrderedAttrdef, TickMark} from './types'

export type FieldKind =
    'select' | 'combo' | 'checkbox' | 'buttons' | 'slider' | 'meter' | 'number' | 'text' | 'textarea' | 'password'
    | 'flags' | 'network' | 'wifi'

/** Sliders only make sense for a few steps. */
const MAX_SLIDER_STEPS = 101
/** The group of attributes that have none. */
export const OTHER_GROUP = 'Other'

/** Merge `defs2` over `defs1`, attribute by attribute; the inputs stay unchanged. */
export function combineAttrdefs(defs1: Attrdefs, defs2: Attrdefs): Attrdefs {
    const combined: Attrdefs = {}
    for (const [name, def] of Object.entries(defs1)) {
        combined[name] = {...def}
    }
    for (const [name, def] of Object.entries(defs2)) {
        combined[name] = {...combined[name], ...def}
    }

    return combined
}

/** A pattern the API sends, or nothing when it is not a valid regular expression. */
function parsePattern(pattern: string): RegExp | undefined {
    try {
        return new RegExp(pattern)
    }
    catch {
        return undefined
    }
}

/** The `definitions` a device or port sends, made fit for the UI; none when the value is not an object. */
export function ownAttrdefs(defs: unknown): Attrdefs {
    if (!defs || typeof defs !== 'object') {
        return {}
    }

    const own: Attrdefs = {}
    for (const [name, apiDef] of Object.entries(defs as Record<string, ApiAttrdef | null>)) {
        if (!apiDef || typeof apiDef !== 'object') {
            continue
        }
        const {pattern, ...def} = apiDef
        own[name] = def as Attrdef
        const regExp = typeof pattern === 'string' ? parsePattern(pattern) : undefined
        if (regExp) {
            own[name].pattern = regExp
        }
    }

    return own
}

/** Group names match without regard to case. */
export function groupKey(group: string): string {
    return group.trim().toLowerCase()
}

/** Known groups have their own title; others show their name with each word capitalized. */
export function groupTitle(group: string): string {
    const known = strings.attrdefs.groups[groupKey(group)]

    return known?.title ?? capitalizeWords(group.trim())
}

/** Only known groups have a description. */
export function groupDescription(group: string): string | undefined {
    return strings.attrdefs.groups[groupKey(group)]?.description
}

const compare = (a: number, b: number): number => (a < b ? -1 : a > b ? 1 : 0)

/**
 * Each group goes at the lowest `order` among its attributes, and the attributes inside it by `order`, then by label.
 * Groups and attributes without an `order` come after the others, and the Other group comes last.
 */
export function orderedAttrdefs(defs: Attrdefs): OrderedAttrdef[] {
    const otherKey = groupKey(OTHER_GROUP)
    const entries = Object.entries(defs).map(([name, def]) => {
        const group = def.group?.trim() ? def.group : OTHER_GROUP
        const order = def.order ?? Infinity

        return {name, def: {...def, group}, key: groupKey(group), order, label: attrLabel(name, def)}
    })

    const groupOrder: Record<string, number> = {}
    for (const entry of entries) {
        groupOrder[entry.key] = Math.min(groupOrder[entry.key] ?? Infinity, entry.order)
    }

    entries.sort((a, b) => (
        compare(Number(a.key === otherKey), Number(b.key === otherKey)) ||
        compare(groupOrder[a.key] ?? Infinity, groupOrder[b.key] ?? Infinity) ||
        a.key.localeCompare(b.key) ||
        compare(a.order, b.order) ||
        a.label.localeCompare(b.label) ||
        a.name.localeCompare(b.name)
    ))

    return entries.map(({name, def}) => ({name, def}))
}

/** The number of steps from `min` to `max`, or null when the range is open. */
function stepCount(def: Attrdef): number | null {
    if (def.min == null || def.max == null) {
        return null
    }

    return (def.max - def.min) / stepOf(def) + 1
}

function stepOf(def: Attrdef): number {
    return def.step ?? (def.integer ? 1 : 0.01)
}

/** The values a slider steps through. */
export function sliderTicks(def: Attrdef): TickMark[] {
    if (def.ticks) {
        return def.ticks
    }
    const count = stepCount(def)
    if (count == null || def.min == null) {
        return []
    }

    const step = stepOf(def)
    const ticks: TickMark[] = []
    for (let i = 0; i < Math.floor(count + 1e-9); i++) {
        // Rounding hides float noise such as 0.30000000000000004.
        const value = Math.round((def.min + i * step) * 1e10) / 1e10
        ticks.push({value, label: String(value)})
    }

    return ticks
}

export function fieldKind(def: Attrdef): FieldKind {
    if (def.meter) {
        return 'meter'
    }
    switch (def.widget) {
        case 'text':
        case 'textarea':
        case 'password':
        case 'slider':
        case 'buttons':
        case 'network':
        case 'wifi':
            return def.widget
    }
    if (def.choices) {
        return def.allowCustom ? 'combo' : 'select'
    }

    switch (def.type) {
        case 'boolean':
            return 'checkbox'
        case 'number': {
            const count = stepCount(def)
            return def.modifiable && count != null && count <= MAX_SLIDER_STEPS + 1e-9 ? 'slider' : 'number'
        }
        case 'flags':
            return 'flags'
        default:
            return 'text'
    }
}

/** The text for an attribute name without a display name, such as "Write Retries" for `write_retries`. */
export function attrLabel(name: string, def: Attrdef): string {
    const words = name.replace(/[^a-z0-9]/gi, ' ').trim().split(/\s+/)

    return def.display_name || words.map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' ')
}

export interface ChoiceItem {
    label: string
    value: number | string
}

export function choiceItems(def: Attrdef): ChoiceItem[] {
    return (def.choices ?? []).map((choice) => {
        // Older servers send plain values.
        if (typeof choice !== 'object' || choice === null) {
            return {label: String(choice), value: choice as number | string}
        }

        return {
            label: choice.display_name || attrLabel(String(choice.value), {}),
            value: choice.value
        }
    })
}

/** What a field shows when there is no value. */
export function emptyValue(kind: FieldKind): unknown {
    switch (kind) {
        case 'checkbox':
            return false
        case 'flags':
            return []
        case 'text':
        case 'textarea':
        case 'password':
            return ''
        default:
            return null
    }
}

/** The value as the field shows and edits it. */
export function valueToUI(def: Attrdef, value: unknown): unknown {
    let ui = value
    if (def.valueToUI) {
        try {
            ui = def.valueToUI(value)
        }
        catch (e) {
            console.error('valueToUI failed', e)
            ui = null
        }
    }

    return ui ?? emptyValue(fieldKind(def))
}

export function valueFromUI(def: Attrdef, value: unknown): unknown {
    return def.valueFromUI ? def.valueFromUI(value) : value
}

function isMultiple(offset: number, step: number): boolean {
    const ratio = offset / step
    return Math.abs(ratio - Math.round(ratio)) < 1e-9 * Math.max(1, Math.abs(ratio))
}

function validateNumber(def: Attrdef, value: unknown): string | null {
    // No number attribute takes null, so a cleared field can't be sent.
    if (value == null || value === '') {
        return strings.attrdefs.validation.required
    }

    const invalid = def.integer ? strings.attrdefs.validation.integer : strings.attrdefs.validation.real
    let num: number
    if (typeof value === 'number') {
        num = value
        if (!Number.isFinite(num) || (def.integer && !Number.isInteger(num))) {
            return invalid
        }
    }
    else {
        const text = String(value)
        if (!(def.integer ? /^-?\d+$/ : /^-?\d+\.?\d*$/).test(text)) {
            return invalid
        }
        num = Number(text)
    }

    if (def.min != null && def.step && !isMultiple(num - def.min, def.step)) {
        return formatText(strings.attrdefs.validation.multiple, {min: def.min, step: def.step})
    }

    return null
}

function validateText(def: Attrdef, value: unknown): string | null {
    const text = String(value ?? '')
    if (def.required && !text) {
        return strings.attrdefs.validation.required
    }
    if (def.min != null && text.length < def.min) {
        return formatText(strings.attrdefs.validation.minLength, {count: def.min})
    }
    if (def.max != null && text.length > def.max) {
        return formatText(strings.attrdefs.validation.maxLength, {count: def.max})
    }
    if (def.pattern && text && !def.pattern.test(text)) {
        return strings.attrdefs.validation.pattern
    }

    return null
}

/** The error message for a value as the field holds it, or null when it is valid. */
export function validateAttr(def: Attrdef, value: unknown, values: Record<string, unknown> = {}): string | null {
    const kind = fieldKind(def)
    let error: string | null = null
    if (kind === 'number') {
        error = validateNumber(def, value)
    }
    else if (kind === 'text' || kind === 'textarea' || kind === 'password') {
        error = validateText(def, value)
    }

    return error ?? def.validate?.(value, values) ?? null
}
