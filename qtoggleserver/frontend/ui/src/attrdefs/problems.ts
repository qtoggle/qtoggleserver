import {strings} from '@/strings'
import {formatText} from '@/utils/format'

import type {MapEntry} from './nested'
import {isJSON, resolveUnion, variantDefs} from './nested'
import type {Attrdef, FieldErrors} from './types'

/** What is wrong with a JSON value, and where, such as `params.ports.pump.address`. */
export interface Problem {
    path: string
    message: string
}

const t = strings.attrdefs.problems

const inObject = (path: string, name: string): string => path ? `${path}.${name}` : name
const inList = (path: string, i: number | string): string => `${path}[${i}]`

function wrongType(def: Attrdef, path: string): Problem {
    return {path, message: formatText(t.type, {type: t.types[def.type ?? 'union']})}
}

function firstProblem<T>(items: T[], check: (item: T) => Problem | null): Problem | null {
    for (const item of items) {
        const problem = check(item)
        if (problem) {
            return problem
        }
    }

    return null
}

/**
 * The first thing that keeps the fields from showing a value: something of the wrong type, or an unknown key. With
 * `hidden`, also a sensitive text that is hidden, where there is no saved one that it could stand for.
 */
export function shapeProblem(def: Attrdef, value: unknown, path: string, hidden?: string): Problem | null {
    if (def.sensitive && hidden !== undefined && value === hidden) {
        return {path, message: t.hidden}
    }
    if (isJSON(def) || (def.nullable && value === null)) {
        return null
    }
    if (def.type === 'union') {
        const problems = variantDefs(def).map(variant => shapeProblem(variant, value, path, hidden))
        // One that is deeper inside comes from a variant of the right type
        return problems.includes(null) ? null : problems.find(p => p?.path !== path) ?? wrongType(def, path)
    }
    if (def.type === 'list') {
        return Array.isArray(value)
            ? firstProblem([...value.entries()], ([i, item]) => (
                    shapeProblem(def.items ?? {}, item, inList(path, i), hidden)
                ))
            : wrongType(def, path)
    }
    if (def.type === 'object') {
        if (!value || typeof value !== 'object' || Array.isArray(value)) {
            return wrongType(def, path)
        }

        return firstProblem(Object.entries(value), ([name, item]) => {
            const inner = def.properties ? def.properties[name] : def.values ?? {}

            return inner && (!def.properties || Object.hasOwn(def.properties, name))
                ? shapeProblem(inner, item, inObject(path, name), hidden)
                : {path: inObject(path, name), message: t.unknown}
        })
    }

    return def.type && typeof value !== def.type ? wrongType(def, path) : null
}

/** The errors of what a field holds, one by one. */
export function fieldProblems(def: Attrdef, value: unknown, errors: FieldErrors | null, path: string): Problem[] {
    if (!errors) {
        return []
    }
    const {def: resolved, value: held} = resolveUnion(def, value)
    const own = errors.message ? [{path, message: errors.message}] : []
    const inside = Object.entries(errors.inside ?? {}).flatMap(([name, error]) => {
        if (resolved.type === 'list') {
            return fieldProblems(resolved.items ?? {}, (held as unknown[])[Number(name)], error, inList(path, name))
        }
        if (resolved.properties) {
            const inner = (held as Record<string, unknown>)[name]

            return fieldProblems(resolved.properties[name] ?? {}, inner, error, inObject(path, name))
        }
        const entry = (held as MapEntry[])[Number(name)]!
        const entryPath = inObject(path, entry.key)

        return [
            ...fieldProblems({}, entry.key, error.inside?.key ?? null, entryPath),
            ...fieldProblems(resolved.values ?? {}, entry.value, error.inside?.value ?? null, entryPath)
        ]
    })

    return [...own, ...inside]
}
