import type {Attrdef} from './types'

/** An entry of an object with free keys, as its field edits it. A list of these can hold an unfinished key. */
export interface MapEntry {
    key: string
    value: unknown
}

/** Stands for a sensitive text that is set. The server's own "set" could pass for the text itself. */
export const PASSWORD_MASK = '*****'

/** Whether a value is a sensitive one that the user has not changed; it must not be sent back. */
export function isMasked(def: Attrdef, value: unknown): boolean {
    return !!def.sensitive && value === PASSWORD_MASK
}

type JSONObject = Record<string, unknown>

/** Whether a definition holds other definitions. */
export function isNested(def: Attrdef): boolean {
    return def.type === 'list' || def.type === 'object'
}

function isObject(value: unknown): value is JSONObject {
    return !!value && typeof value === 'object' && !Array.isArray(value)
}

/**
 * A value as its field edits it: objects with free keys become lists of entries, and sensitive texts become a mask.
 */
export function nestedToUI(def: Attrdef, value: unknown): unknown {
    if (def.sensitive && typeof value === 'string') {
        return value ? PASSWORD_MASK : ''
    }
    if (def.nullable && value === null) {
        return null
    }
    if (def.type === 'list') {
        return Array.isArray(value) ? value.map(item => nestedToUI(def.items ?? {}, item)) : []
    }
    if (def.type !== 'object') {
        return value
    }

    const object = isObject(value) ? value : {}
    if (def.properties) {
        return Object.fromEntries(Object.entries(def.properties)
            .filter(([key]) => Object.hasOwn(object, key))
            .map(([key, inner]) => [key, nestedToUI(inner, object[key])]))
    }

    return Object.entries(object).map(([key, item]): MapEntry => ({key, value: nestedToUI(def.values ?? {}, item)}))
}

export function nestedFromUI(def: Attrdef, value: unknown): unknown {
    if (value === null) {
        return null
    }
    if (def.type === 'list') {
        return (value as unknown[]).map(item => nestedFromUI(def.items ?? {}, item))
    }
    if (def.type !== 'object') {
        return value
    }
    if (def.properties) {
        const {properties} = def

        return Object.fromEntries(Object.entries(value as JSONObject)
            .filter(([key, item]) => !isMasked(properties[key] ?? {}, item))
            .map(([key, item]) => [key, nestedFromUI(properties[key] ?? {}, item)]))
    }

    return Object.fromEntries((value as MapEntry[])
        .map(entry => [entry.key, nestedFromUI(def.values ?? {}, entry.value)]))
}

/** What a field starts with when the user adds an item, an entry or an optional object. */
export function newUIValue(def: Attrdef): unknown {
    if (def.nullable && !isNested(def)) {
        return null
    }

    switch (def.type) {
        case 'boolean':
            return false
        case 'string':
            return def.choices ? null : ''
        case 'list':
            return []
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
            return null
    }
}
