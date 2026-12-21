import {strings} from '@/strings'
import {deepEqual} from '@/utils/deep-equal'
import {capitalizeWords, formatText} from '@/utils/format'

import type {Attrdef, Attrdefs, OrderedAttrdef, TickMark} from './types'

export type FieldKind =
    'select' | 'combo' | 'checkbox' | 'buttons' | 'slider' | 'meter' | 'number' | 'text' | 'textarea' | 'password'
    | 'flags' | 'json' | 'network' | 'wifi'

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

/** Whether the UI knows the type of a definition, and of all the definitions inside it. */
function isSupported(def: unknown): boolean {
    if (!def || typeof def !== 'object') {
        return false
    }

    const {type, items, properties, values, keys} = def as Attrdef
    switch (type) {
        case 'boolean':
        case 'number':
        case 'string':
            return true
        case 'list':
            return isSupported(items)
        case 'object':
            return properties
                ? Object.values(properties).every(isSupported)
                : isSupported(values) && (!keys || isSupported(keys))
        default:
            return false
    }
}

/**
 * The `definitions` a device or port sends, without those of a type the UI does not know. A definition without a type
 * stays, since it may change only some fields of a standard one.
 */
export function ownAttrdefs(defs: unknown): Attrdefs {
    if (!defs || typeof defs !== 'object') {
        return {}
    }

    return Object.fromEntries(Object.entries(defs).filter(([, def]) => (
        def && typeof def === 'object' && (def.type === undefined || isSupported(def))
    )))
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
        case 'list':
        case 'object':
            return 'json'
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

    if (def.min != null && num < def.min) {
        return formatText(strings.attrdefs.validation.minValue, {min: def.min})
    }
    if (def.max != null && num > def.max) {
        return formatText(strings.attrdefs.validation.maxValue, {max: def.max})
    }
    if (def.min != null && def.step && !isMultiple(num - def.min, def.step)) {
        return formatText(strings.attrdefs.validation.multiple, {min: def.min, step: def.step})
    }

    return null
}

/** Patterns that are not valid JavaScript regular expressions match anything; the server still checks them. */
function matchesPattern(pattern: string, text: string): boolean {
    try {
        return new RegExp(pattern).test(text)
    }
    catch {
        return true
    }
}

/** Whether a text can't be empty. */
export function needsText(def: Attrdef): boolean {
    return def.type === 'string' && !!def.min
}

function validateText(def: Attrdef, value: unknown): string | null {
    const text = String(value ?? '')
    if (!text && needsText(def)) {
        return strings.attrdefs.validation.required
    }
    if (def.min != null && text.length < def.min) {
        return formatText(strings.attrdefs.validation.minLength, {count: def.min})
    }
    if (def.max != null && text.length > def.max) {
        return formatText(strings.attrdefs.validation.maxLength, {count: def.max})
    }
    if (def.pattern && text && !matchesPattern(def.pattern, text)) {
        return strings.attrdefs.validation.pattern
    }

    return null
}

/** What is wrong with a value, and the labels that lead to it inside a list or an object. */
interface Problem {
    path: string[]
    message: string
}

/** The keys of an object with free keys follow the same rule as port ids. */
const MAP_KEY_PATTERN = '^[_a-zA-Z][a-zA-Z0-9_.-]{0,255}$'

function problem(message: string | null): Problem | null {
    return message == null ? null : {path: [], message}
}

/** Check a value found at `label` inside a list or an object. */
function validateInside(label: string, def: Attrdef, value: unknown): Problem | null {
    const inner = validateJSON(def, value)

    return inner && {...inner, path: [label, ...inner.path]}
}

function validateCount(def: Attrdef, count: number): Problem | null {
    if (def.min != null && count < def.min) {
        return problem(formatText(strings.attrdefs.validation.minItems, {count: def.min}))
    }
    if (def.max != null && count > def.max) {
        return problem(formatText(strings.attrdefs.validation.maxItems, {count: def.max}))
    }

    return null
}

function validateList(def: Attrdef, list: unknown[]): Problem | null {
    const error = validateCount(def, list.length)
    if (error) {
        return error
    }

    for (const [i, value] of list.entries()) {
        const label = formatText(strings.attrdefs.validation.item, {number: i + 1})
        const inner = validateInside(label, def.items ?? {}, value)
        if (inner) {
            return inner
        }
        const first = def.unique ? list.findIndex(other => deepEqual(other, value)) : i
        if (first < i) {
            return {path: [label], message: formatText(strings.attrdefs.validation.duplicate, {number: first + 1})}
        }
    }

    return null
}

function validateProperties(properties: Attrdefs, object: Record<string, unknown>): Problem | null {
    const unknown = Object.keys(object).find(key => !Object.hasOwn(properties, key))
    if (unknown != null) {
        return {path: [unknown], message: strings.attrdefs.validation.unknownKey}
    }

    for (const [key, def] of Object.entries(properties)) {
        const label = attrLabel(key, def)
        if (Object.hasOwn(object, key)) {
            const inner = validateInside(label, def, object[key])
            if (inner) {
                return inner
            }
        }
        else if (def.required) {
            return {path: [label], message: strings.attrdefs.validation.required}
        }
    }

    return null
}

function validateMap(def: Attrdef, object: Record<string, unknown>): Problem | null {
    const error = validateCount(def, Object.keys(object).length)
    if (error) {
        return error
    }

    for (const [key, value] of Object.entries(object)) {
        if (!matchesPattern(MAP_KEY_PATTERN, key)) {
            return {path: [key], message: strings.attrdefs.validation.invalidKey}
        }
        const inner = (def.keys && validateInside(key, def.keys, key)) ?? validateInside(key, def.values ?? {}, value)
        if (inner) {
            return inner
        }
    }

    return null
}

/** Check a value as the API takes it, by the same rules as the server. */
function validateJSON(def: Attrdef, value: unknown): Problem | null {
    const messages = strings.attrdefs.validation
    let error: string | null = null
    switch (def.type) {
        case 'boolean':
            error = typeof value === 'boolean' ? null : messages.boolean
            break
        case 'number':
            if (typeof value === 'number') {
                error = validateNumber(def, value)
            }
            else {
                error = def.integer ? messages.integer : messages.real
            }
            break
        case 'string':
            if (typeof value !== 'string') {
                error = messages.text
            }
            else {
                error = validateText(def, value)
                // A text field may be left empty, whatever its pattern; the server is stricter.
                if (!error && !value && def.pattern && !matchesPattern(def.pattern, value)) {
                    error = messages.pattern
                }
            }
            break
        case 'list':
            return Array.isArray(value) ? validateList(def, value) : problem(messages.list)
        case 'object': {
            if (!value || typeof value !== 'object' || Array.isArray(value)) {
                return problem(messages.object)
            }
            const object = value as Record<string, unknown>

            return def.properties ? validateProperties(def.properties, object) : validateMap(def, object)
        }
    }

    if (!error && def.choices && !choiceItems(def).some(item => item.value === value)) {
        error = messages.choice
    }

    return problem(error)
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
    else if (kind === 'json') {
        const found = validateJSON(def, value)
        error = found && (found.path.length
            ? formatText(strings.attrdefs.validation.at, {path: found.path.join(', '), message: found.message})
            : found.message)
    }

    return error ?? def.validate?.(value, values) ?? null
}
