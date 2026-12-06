// `repeatCount` of a sequence: 1 plays once, 2 or more repeats, 0 repeats forever.

export const MIN_REPEAT_COUNT = 2

export function repeatState(count: number): {repeat: boolean, forever: boolean} {
    return {repeat: count !== 1, forever: count === 0}
}

export function repeatCountFor(repeat: boolean, forever: boolean, count: number): number {
    if (!repeat) {
        return 1
    }
    return forever ? 0 : Math.max(MIN_REPEAT_COUNT, count)
}
