import {strings} from '@/strings'
import {formatText} from '@/utils/format'

import {attrLabel, choiceItems, innerDef} from './build'
import type {MapEntry, UnionValue} from './nested'
import {isJSON, resolveUnion, variantDefs} from './nested'
import type {Attrdef, Attrdefs, FieldErrors} from './types'

/** Leads to a value inside an attribute: the attribute's name, then property names and positions in lists and maps. */
export type EntryPath = (string | number)[]

/** A value that a path goes through. */
export interface PathStep {
    path: EntryPath
    label: string
    def: Attrdef
    value: unknown
    errors?: FieldErrors
    /** Set for the items of lists and the entries of maps, which a panel can show. */
    entry?: {
        /** Set for the entries of maps. */
        key?: string
        /** What is wrong with the key. */
        keyError?: string
    }
}

/** The definition of a map's keys, ready for the field that edits one. */
export function keyDef(def: Attrdef): Attrdef {
    const keys = def.keys ?? {type: 'string'}

    return {...innerDef(keys, !!def.modifiable), display_name: keys.display_name || strings.attrdefs.nested.key,
        required: true}
}

/** What each item of a list or each value of a map must match, ready for its field. */
export function entryDef(def: Attrdef): Attrdef {
    return innerDef((def.type === 'list' ? def.items : def.values) ?? {}, !!def.modifiable)
}

/** A map entry goes by its key, and a list item by its first text or number, if it has any. */
export function entryTitle(def: Attrdef, list: unknown[], i: number): string {
    const fallback = formatText(strings.attrdefs.nested.entry, {number: i + 1})
    if (def.type === 'object') {
        return (list[i] as MapEntry).key || fallback
    }

    const {def: itemDef, value: item} = resolveUnion(def.items ?? {}, list[i])
    for (const [name, property] of Object.entries(itemDef.properties ?? {})) {
        const {def: inner, value} = resolveUnion(property, (item as Record<string, unknown> | null)?.[name])
        if (inner.sensitive || isJSON(inner)) {
            continue
        }
        if ((typeof value === 'string' && value) || typeof value === 'number') {
            return choiceItems(inner).find(choice => choice.value === value)?.label ?? String(value)
        }
    }

    return fallback
}

/** What is wrong with an entry, as its row in the list tells it. */
export function entryError(errors: FieldErrors | undefined, isMap: boolean): string | undefined {
    const message = isMap ? errors?.inside?.key?.message : errors?.message

    return message ?? (errors ? strings.attrdefs.nested.invalid : undefined)
}

/** The step from a value to one it holds, or null when it does not hold it. */
function nextStep({path, errors, ...holder}: PathStep, name: string | number): PathStep | null {
    const {def, value} = resolveUnion(holder.def, holder.value)
    const next = {path: [...path, name]}
    const inside = errors?.inside?.[name]
    if (Array.isArray(value)) {
        const i = Number(name)
        if (i >= value.length) {
            return null
        }

        const step = {...next, label: entryTitle(def, value, i), def: entryDef(def)}
        if (def.type === 'list') {
            return {...step, value: value[i], errors: inside, entry: {}}
        }
        const {key, value: item} = value[i] as MapEntry
        const keyError = inside?.inside?.key?.message

        return {...step, value: item, errors: inside?.inside?.value, entry: {key, keyError}}
    }

    const inner = def.properties?.[name]
    const item = (value as Record<string, unknown> | undefined)?.[name]
    if (!inner || item === undefined) {
        return null
    }

    return {...next, label: attrLabel(String(name), inner), def: innerDef(inner, !!def.modifiable), value: item,
        errors: inside}
}

/** All the values that a path goes through, or null when it no longer leads anywhere. */
export function followPath(
    defs: Attrdefs, values: Record<string, unknown>, errors: Record<string, FieldErrors>, path: EntryPath
): PathStep[] | null {
    const [name, ...rest] = path
    const def = defs[name ?? '']
    if (!def) {
        return null
    }

    const steps: PathStep[] = [{
        path: [name!], label: attrLabel(String(name), def), def, value: values[name!], errors: errors[name!]
    }]
    for (const next of rest) {
        const step = nextStep(steps.at(-1)!, next)
        if (!step) {
            return null
        }
        steps.push(step)
    }

    return steps
}

/** A copy of `value` with the entry at `path`, relative to it, changed: its value, its key, or both. */
export function changeAt(def: Attrdef, value: unknown, path: EntryPath, change: Partial<MapEntry>): unknown {
    const [name, ...rest] = path
    if (name === undefined) {
        return change.value
    }
    if (def.type === 'union') {
        const union = value as UnionValue

        return {...union, value: changeAt(variantDefs(def)[union.variant] ?? {}, union.value, path, change)}
    }
    if (!Array.isArray(value)) {
        const object = value as Record<string, unknown>

        return {...object, [name]: changeAt(def.properties?.[name] ?? {}, object[name], rest, change)}
    }

    return value.map((item, i) => {
        if (i !== name) {
            return item
        }
        if (def.type === 'list') {
            return changeAt(def.items ?? {}, item, rest, change)
        }
        const entry = item as MapEntry

        return {...entry, ...(rest.length ? {value: changeAt(def.values ?? {}, entry.value, rest, change)} : change)}
    })
}
