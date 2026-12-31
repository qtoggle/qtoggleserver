import {strings} from '@/strings'
import {deepEqual} from '@/utils/deep-equal'
import {capitalizeWords, formatText} from '@/utils/format'

import type {MapEntry} from './nested'
import {
    isJSON, isLarge, isMasked, isNested, nestedFromUI, nestedToUI, parseJSON, resolveUnion, variantDefs
} from './nested'
import type {Attrdef, Attrdefs, ChoiceDetails, FieldErrors, OrderedAttrdef, TickMark} from './types'

export type FieldKind =
    'select' | 'combo' | 'checkbox' | 'buttons' | 'slider' | 'meter' | 'number' | 'text' | 'textarea' | 'password'
    | 'list' | 'map' | 'group' | 'entries' | 'union' | 'json' | 'network' | 'wifi'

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

    const {type, items, properties, values, keys, variants} = def as Attrdef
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
        case 'union':
            return !!variants?.length && variants.every(isSupported)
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

/** Goes after any order that a definition sets. */
const BASE_ORDER = 1e6

/** Like `orderedAttrdefs()`, but for the keys of an object: those without an order stay as they are defined. */
export function orderedProperties(properties: Attrdefs): OrderedAttrdef[] {
    return orderedAttrdefs(Object.fromEntries(Object.entries(properties)
        .map(([name, def], i) => [name, {...def, order: def.order ?? BASE_ORDER + i}])))
}

export interface AttrdefSection {
    key: string
    name: string
    entries: OrderedAttrdef[]
}

/** Runs of consecutive attributes of the same group, for definitions in display order. */
export function attrdefSections(entries: OrderedAttrdef[]): AttrdefSection[] {
    const sections: AttrdefSection[] = []
    for (const entry of entries) {
        const name = entry.def.group ?? OTHER_GROUP
        const key = groupKey(name)
        const last = sections.at(-1)
        if (last?.key === key) {
            last.entries.push(entry)
        }
        else {
            sections.push({key, name, entries: [entry]})
        }
    }

    return sections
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
        case 'number':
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
            // A slider can't show null.
            const count = def.nullable ? null : stepCount(def)
            return def.modifiable && count != null && count <= MAX_SLIDER_STEPS + 1e-9 ? 'slider' : 'number'
        }
        case 'string':
            return def.sensitive ? 'password' : 'text'
        case 'list':
            return isLarge(def.items ?? {}) ? 'entries' : 'list'
        case 'object':
            return def.properties ? 'group' : isLarge(def.values ?? {}) ? 'entries' : 'map'
        case 'union':
            return 'union'
        default:
            return isJSON(def) ? 'json' : def.sensitive ? 'password' : 'text'
    }
}

/**
 * A definition found inside a list or an object, ready for its field. Numbers get no slider, since a slider can't show
 * that a value is missing.
 */
export function innerDef(def: Attrdef, modifiable: boolean): Attrdef {
    const widget = def.type === 'number' && !def.choices ? 'number' : undefined

    return {...def, modifiable, required: !!def.required, widget}
}

/** The text for an attribute name without a display name, such as "Write Retries" for `write_retries`. */
export function attrLabel(name: string, def: Attrdef): string {
    const words = name.replace(/[^a-z0-9]/gi, ' ').trim().split(/\s+/)

    return def.display_name || words.map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' ')
}

export interface ChoiceItem extends ChoiceDetails {
    label: string
    value: number | string
    /** Offered whatever the search. */
    pinned?: boolean
}

export function choiceItems(def: Attrdef): ChoiceItem[] {
    return (def.choices ?? []).map((choice) => {
        // COMPAT: older implementations send plain values.
        if (typeof choice !== 'object' || choice === null) {
            return {label: String(choice), value: choice as number | string}
        }

        const {display_name: name, value, ...details} = choice

        return {...details, label: name || attrLabel(String(value), {}), value}
    })
}

/** A simple value as text, whether as the API gives it or as its field holds it. */
export function simpleText(def: Attrdef, value: unknown): string {
    const resolved = value && typeof value === 'object' ? resolveUnion(def, value) : {def, value}
    if (typeof resolved.value === 'boolean') {
        return resolved.value ? strings.attrdefs.yes : strings.attrdefs.no
    }

    return choiceItems(resolved.def).find(item => item.value === resolved.value)?.label ?? String(resolved.value)
}

/** The default of a value that may be missing, as text; objects have none. */
function defaultText(def: Attrdef): string {
    const value = def.default
    if (Array.isArray(value)) {
        return value.some(item => item && typeof item === 'object')
            ? ''
            : value.map(item => simpleText(def.items ?? {}, item)).join(', ')
    }

    return value == null || typeof value === 'object' ? '' : simpleText(def, value)
}

/** What a field that may be left empty says when it is, such as "Default (10)". */
export function notSetLabel(def: Attrdef): string {
    const value = defaultText(def)

    return value ? formatText(strings.attrdefs.nested.default, {value}) : strings.attrdefs.nested.notSet
}

/** Whether an empty field stands for a default other than null, so that null needs a choice of its own. */
export function hasOwnNull(def: Attrdef, clearable?: boolean): boolean {
    return !!def.nullable && !!clearable && def.default != null
}

/** What the picker of a union calls a variant. */
export function variantLabel(def: Attrdef): string {
    return def.display_name || strings.attrdefs.types[def.type ?? 'json']
}

/** What a field shows when there is no value. */
export function emptyValue(kind: FieldKind): unknown {
    switch (kind) {
        case 'checkbox':
            return false
        case 'text':
        case 'textarea':
        case 'password':
        case 'json':
            return ''
        default:
            return null
    }
}

/** The value as the field shows and edits it. */
export function valueToUI(def: Attrdef, value: unknown): unknown {
    if (isNested(def) || isJSON(def) || (def.sensitive && typeof value === 'string')) {
        return nestedToUI(def, value)
    }
    if (def.nullable && value == null) {
        return null
    }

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
    if (isNested(def) || isJSON(def)) {
        return nestedFromUI(def, value)
    }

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

function validateExcluded(def: Attrdef, value: unknown): string | null {
    return def.exclude?.includes(value as number | string) ? strings.attrdefs.validation.exclude : null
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

/** The keys of any object with free keys. */
const MAP_KEY_DEF: Attrdef = {type: 'string', min: 1, max: 256}

/** Check a simple value inside a list or an object, by the same rules as the server. */
function validateSimple(def: Attrdef, value: unknown): string | null {
    const messages = strings.attrdefs.validation
    if (def.type && typeof value !== def.type) {
        return messages.required
    }

    let error: string | null = null
    if (typeof value === 'number') {
        error = validateNumber(def, value)
    }
    else if (typeof value === 'string') {
        error = validateText(def, value)
        // A text field may be left empty, whatever its pattern; the server is stricter.
        if (!error && !value && def.pattern && !matchesPattern(def.pattern, value)) {
            error = messages.pattern
        }
    }
    if (!error && def.choices && !def.allowCustom && !choiceItems(def).some(item => item.value === value)) {
        error = messages.choice
    }

    return error ?? validateExcluded(def, value)
}

function validateJSON(value: unknown): string | null {
    if (value === undefined || value === '') {
        return strings.attrdefs.validation.required
    }

    return parseJSON(value) === undefined ? strings.attrdefs.validation.json : null
}

function validateCount(def: Attrdef, count: number): string | null {
    if (def.min != null && count < def.min) {
        return formatText(strings.attrdefs.validation.minItems, {count: def.min})
    }
    if (def.max != null && count > def.max) {
        return formatText(strings.attrdefs.validation.maxItems, {count: def.max})
    }

    return null
}

function listErrors(def: Attrdef, list: unknown[]): Record<string, FieldErrors | null> {
    return Object.fromEntries(list.map((value, i) => {
        const first = def.unique ? list.findIndex(other => deepEqual(other, value)) : i
        const duplicate = first < i
            ? {message: formatText(strings.attrdefs.validation.duplicate, {number: first + 1})}
            : null

        return [i, nestedErrors(def.items ?? {}, value) ?? duplicate]
    }))
}

function mapErrors(def: Attrdef, entries: MapEntry[]): Record<string, FieldErrors | null> {
    const keyError = (key: string, i: number): string | null => {
        const error = validateSimple(MAP_KEY_DEF, key) ?? (def.keys ? validateSimple(def.keys, key) : null)
        const repeated = entries.findIndex(entry => entry.key === key) < i

        return error ?? (repeated ? strings.attrdefs.validation.duplicateKey : null)
    }

    return Object.fromEntries(entries.map(({key, value}, i) => {
        const message = keyError(key, i)

        return [i, collect(null, {key: message ? {message} : null, value: nestedErrors(def.values ?? {}, value)})]
    }))
}

function propertyErrors(properties: Attrdefs, object: Record<string, unknown>): Record<string, FieldErrors | null> {
    return Object.fromEntries(Object.entries(properties).map(([key, def]) => {
        if (Object.hasOwn(object, key)) {
            return [key, nestedErrors(def, object[key])]
        }

        return [key, def.required ? {message: strings.attrdefs.validation.required} : null]
    }))
}

/** Put the errors of a value and of what it holds together, or give null when there are none. */
function collect(message: string | null, inside: Record<string, FieldErrors | null>): FieldErrors | null {
    const found = Object.entries(inside).filter((entry): entry is [string, FieldErrors] => !!entry[1])
    if (!message && !found.length) {
        return null
    }

    return {...(message && {message}), ...(found.length && {inside: Object.fromEntries(found)})}
}

/** What is wrong with a value as its field holds it, at any depth. */
function nestedErrors(def: Attrdef, value: unknown): FieldErrors | null {
    if ((def.nullable && value === null) || isMasked(def, value)) {
        return null
    }
    if (def.type === 'list') {
        const list = value as unknown[]

        return collect(validateCount(def, list.length), listErrors(def, list))
    }
    if (def.type === 'union') {
        const resolved = resolveUnion(def, value)

        return nestedErrors(resolved.def, resolved.value)
    }
    if (def.type === 'object' && def.properties) {
        return collect(null, propertyErrors(def.properties, value as Record<string, unknown>))
    }
    if (def.type === 'object') {
        const entries = value as MapEntry[]

        return collect(validateCount(def, entries.length), mapErrors(def, entries))
    }
    if (isJSON(def)) {
        return collect(validateJSON(value), {})
    }

    return collect(validateSimple(def, value), {})
}

/** Whether a value, as the API gives it, has the JSON type of a definition and no keys that it doesn't know. */
function hasType(def: Attrdef, value: unknown): boolean {
    switch (def.type) {
        case 'list':
            return Array.isArray(value)
        case 'object':
            return !!value && typeof value === 'object' && !Array.isArray(value) &&
                (!def.properties || Object.keys(value).every(key => Object.hasOwn(def.properties!, key)))
        case 'union':
            return variantDefs(def).some(variant => hasType(variant, value))
        case undefined:
            return true
        default:
            return typeof value === def.type
    }
}

/** The position of the first variant that a value matches; for one that matches none, the first of its type. */
export function variantOf(def: Attrdef, value: unknown): number {
    const defs = variantDefs(def)
    const ofType = defs.map(variant => hasType(variant, value))
    const matching = defs.findIndex((variant, i) => ofType[i] && !nestedErrors(variant, nestedToUI(variant, value)))

    return matching >= 0 ? matching : Math.max(0, ofType.indexOf(true))
}

/** The error message for a simple value as the field holds it, or null when it is valid. */
export function validateAttr(def: Attrdef, value: unknown, values: Record<string, unknown> = {}): string | null {
    if ((def.nullable && value === null) || isMasked(def, value)) {
        return null
    }

    const kind = fieldKind(def)
    let error: string | null = null
    if (kind === 'number') {
        error = validateNumber(def, value)
    }
    else if (kind === 'text' || kind === 'textarea' || kind === 'password') {
        error = validateText(def, value)
    }

    return error ?? validateExcluded(def, value) ?? def.validate?.(value, values) ?? null
}

/** What is wrong with the value of a field and with what it holds, or null when all is valid. */
export function fieldErrors(def: Attrdef, value: unknown, values: Record<string, unknown> = {}): FieldErrors | null {
    return isNested(def) || isJSON(def) ? nestedErrors(def, value) : collect(validateAttr(def, value, values), {})
}
