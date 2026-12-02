/** Compare JSON-like values. */
export function deepEqual(a: unknown, b: unknown): boolean {
    if (a === b) {
        return true
    }
    if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) {
        return false
    }
    if (Array.isArray(a) !== Array.isArray(b)) {
        return false
    }

    const aObj = a as Record<string, unknown>
    const bObj = b as Record<string, unknown>
    const aKeys = Object.keys(aObj)
    if (aKeys.length !== Object.keys(bObj).length) {
        return false
    }

    return aKeys.every(key => Object.hasOwn(bObj, key) && deepEqual(aObj[key], bObj[key]))
}
