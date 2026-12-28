import {variantOf} from './build'
import type {Attrdef} from './types'

/** An entry of an object with free keys, as its field edits it. A list of these can hold an unfinished key. */
export interface MapEntry {
    key: string
    value: unknown
}

/** The value of a union, as its field edits it. The variant can't be told from a value that is only half typed. */
export interface UnionValue {
    variant: number
    value: unknown
}

/** The variants of a union. What the union says about disclosing and changing the value goes for all of them. */
export function variantDefs(def: Attrdef): Attrdef[] {
    return (def.variants ?? []).map(variant => ({
        ...variant, sensitive: def.sensitive || variant.sensitive, modifiable: def.modifiable
    }))
}

/** The variant that a union value is of and the value itself, or the same definition and value if it's no union. */
export function resolveUnion(def: Attrdef, value: unknown): {def: Attrdef, value: unknown} {
    if (def.type !== 'union' || value == null) {
        return {def, value}
    }
    const {variant, value: inner} = value as UnionValue

    return resolveUnion(variantDefs(def)[variant] ?? {}, inner)
}

/** Stands for a sensitive text that is set. The server's own "set" could pass for the text itself. */
export const PASSWORD_MASK = '*****'

/** Whether a value is a sensitive one that the user has not changed; it must not be sent back. */
export function isMasked(def: Attrdef, value: unknown): boolean {
    const resolved = resolveUnion(def, value)

    return !!resolved.def.sensitive && resolved.value === PASSWORD_MASK
}

/** What the server shows instead of a sensitive param; sending it back keeps the saved value. */
export const HIDDEN = 'set'

/** Whether a value has a hidden secret at any depth. */
export function holdsMask(def: Attrdef, value: unknown): boolean {
    return holdsSecret(def) && JSON.stringify(value)?.includes(JSON.stringify(PASSWORD_MASK))
}

/** Whether values of a definition may have secrets at any depth. */
export function holdsSecret(def: Attrdef): boolean {
    return !!def.sensitive || [
        def.items, def.values, ...(def.variants ?? []), ...Object.values(def.properties ?? {})
    ].some(inner => !!inner && holdsSecret(inner))
}

/** Whether any value will do, since the definition has no type; its field edits it as JSON text. */
export function isJSON(def: Attrdef): boolean {
    return !def.type && !def.sensitive && !def.choices && !def.widget
}

type JSONObject = Record<string, unknown>

/** Whether a definition holds other definitions. */
export function isNested(def: Attrdef): boolean {
    return def.type === 'list' || def.type === 'object' || def.type === 'union'
}

/** Whether values may be lists, objects or JSON, which don't fit in a row. */
export function isLarge(def: Attrdef): boolean {
    return def.type === 'union' ? !!def.variants?.some(isLarge) : isNested(def) || isJSON(def)
}

export function isObject(value: unknown): value is JSONObject {
    return !!value && typeof value === 'object' && !Array.isArray(value)
}

/**
 * A value as its field edits it: objects with free keys become lists of entries, values of unions come with their
 * variant, and sensitive texts become a mask. With `hidden`, only that text does, as the others are new ones.
 */
export function nestedToUI(def: Attrdef, value: unknown, hidden?: string): unknown {
    if (def.type === 'union' && !(def.nullable && value === null)) {
        const variant = variantOf(def, value)

        return {variant, value: nestedToUI(variantDefs(def)[variant] ?? {}, value, hidden)}
    }
    if (def.sensitive && typeof value === 'string') {
        return value && (hidden === undefined || value === hidden) ? PASSWORD_MASK : value
    }
    if (def.nullable && value === null) {
        return null
    }
    if (isJSON(def)) {
        return value === undefined ? undefined : JSON.stringify(value, null, 4)
    }
    if (def.type === 'list') {
        return Array.isArray(value) ? value.map(item => nestedToUI(def.items ?? {}, item, hidden)) : []
    }
    if (def.type !== 'object') {
        return value
    }

    const object = isObject(value) ? value : {}
    if (def.properties) {
        return Object.fromEntries(Object.entries(def.properties)
            .filter(([key]) => Object.hasOwn(object, key))
            .map(([key, inner]) => [key, nestedToUI(inner, object[key], hidden)]))
    }

    return Object.entries(object)
        .map(([key, item]): MapEntry => ({key, value: nestedToUI(def.values ?? {}, item, hidden)}))
}

/** The value behind a JSON text, or undefined when the text is not valid. */
export function parseJSON(text: unknown): unknown {
    try {
        return JSON.parse(String(text))
    }
    catch {
        return undefined
    }
}

/**
 * The value to send for what a field holds. Sensitive values that the user has not changed are left out of objects, or
 * replaced with `unchanged` for a server that takes a missing value as removed.
 */
export function nestedFromUI(def: Attrdef, value: unknown, unchanged?: string): unknown {
    if (value === null) {
        return null
    }
    if (def.type === 'union') {
        const resolved = resolveUnion(def, value)

        return nestedFromUI(resolved.def, resolved.value, unchanged)
    }
    if (unchanged !== undefined && isMasked(def, value)) {
        return unchanged
    }
    if (isJSON(def)) {
        return parseJSON(value)
    }
    if (def.type === 'list') {
        return (value as unknown[]).map(item => nestedFromUI(def.items ?? {}, item, unchanged))
    }
    if (def.type !== 'object') {
        return value
    }
    if (def.properties) {
        const {properties} = def

        return Object.fromEntries(Object.entries(value as JSONObject)
            .filter(([key, item]) => unchanged !== undefined || !isMasked(properties[key] ?? {}, item))
            .map(([key, item]) => [key, nestedFromUI(properties[key] ?? {}, item, unchanged)]))
    }

    return Object.fromEntries((value as MapEntry[])
        .map(entry => [entry.key, nestedFromUI(def.values ?? {}, entry.value, unchanged)]))
}

/** What a field starts with when the user overrides an inherited value. Hidden secrets can't be copied. */
export function overriddenValue(def: Attrdef): unknown {
    const value = def.inherited?.value

    return isMasked(def, value) ? undefined : nestedToUI(def, nestedFromUI(def, value))
}

/** What a field starts with when the user adds an item, an entry or an optional object. */
export function newUIValue(def: Attrdef): unknown {
    if (def.nullable && !isLarge(def)) {
        return null
    }

    switch (def.type) {
        case 'boolean':
            return false
        case 'string':
            return def.choices ? null : ''
        case 'list':
            return []
        case 'union':
            return {variant: 0, value: newUIValue(def.variants?.[0] ?? {})}
        case 'object':
            if (!def.properties) {
                return []
            }

            // A switch or a list can't show that its value is missing, so the required ones start with one.
            return Object.fromEntries(Object.entries(def.properties)
                .filter(([, inner]) => (
                    inner.required && (inner.nullable || inner.type === 'boolean' || isNested(inner))
                ))
                .map(([key, inner]) => [key, inner.nullable ? null : newUIValue(inner)]))
        default:
            return isJSON(def) ? '' : null
    }
}
