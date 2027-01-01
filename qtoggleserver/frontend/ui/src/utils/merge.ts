import {deepEqual} from './deep-equal'

type Tree = Record<string, unknown>

const MISSING = Symbol('missing')

function isTree(value: unknown): value is Tree {
    return !!value && typeof value === 'object' && !Array.isArray(value)
}

/**
 * Bring the changes from `base` to `theirs` into `mine`, which also comes from `base`. Objects merge key by key, except
 * those that `whole` picks. Where both sides changed the same value, `mine` stays, and `conflict` tells so.
 */
export function mergeChanges<T>(
    base: T, mine: T, theirs: T, whole: (value: Tree) => boolean = () => false
): {value: T, conflict: boolean} {
    if (deepEqual(mine, base)) {
        return {value: theirs, conflict: false}
    }
    if (deepEqual(theirs, base) || deepEqual(mine, theirs)) {
        return {value: mine, conflict: false}
    }
    const trees = ([theirs, mine, base] as unknown[]).filter(isTree).filter(tree => !whole(tree))
    if (trees.length < 3) {
        return {value: mine, conflict: true}
    }

    const result: Tree = {}
    let conflict = false
    for (const key of new Set(trees.flatMap(Object.keys))) {
        const [t, m, b] = trees.map(tree => Object.hasOwn(tree, key) ? tree[key] : MISSING)
        const merged = mergeChanges(b, m, t, whole)
        conflict ||= merged.conflict
        if (merged.value !== MISSING) {
            result[key] = merged.value
        }
    }

    return {value: result as T, conflict}
}
