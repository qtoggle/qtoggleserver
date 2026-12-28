import {strings} from '@/strings'
import {deepEqual} from '@/utils/deep-equal'
import {formatText} from '@/utils/format'

import {attrLabel, simpleText, variantOf} from './build'
import {HIDDEN, holdsMask, isLarge, isObject, nestedFromUI, variantDefs} from './nested'
import type {Attrdef} from './types'

const MAX_PLACES = 3
const MAX_VALUE_LENGTH = 40

/**
 * Where two values differ, each place as the labels that lead to it; an empty one stands for the whole value. The
 * values are as the API gives them. Two hidden secrets count as equal.
 */
export function differences(def: Attrdef, a: unknown, b: unknown): string[][] {
    if (deepEqual(a, b) || (def.sensitive && [a, b].includes(HIDDEN) && a && b)) {
        return []
    }
    if (def.type === 'union') {
        const variant = variantOf(def, a)

        return variant === variantOf(def, b) ? differences(variantDefs(def)[variant] ?? {}, a, b) : [[]]
    }
    if (def.type !== 'object' || !isObject(a) || !isObject(b)) {
        return [[]]
    }

    return [...new Set([...Object.keys(a), ...Object.keys(b)])].flatMap((key) => {
        const inner = def.properties?.[key] ?? def.values ?? {}
        const [valueA, valueB] = [a, b].map(object => Object.hasOwn(object, key) ? object[key] : inner.default)
        const label = def.properties ? attrLabel(key, inner) : key

        return differences(inner, valueA, valueB).map(place => [label, ...place])
    })
}

/** Tells how a value compares with the one of the profile that it overrides. Both are as their field holds them. */
export function overrideText(def: Attrdef, value: unknown): string {
    const t = strings.drivers.profile
    const profileValue = def.inherited?.value
    if (value === undefined) {
        return t.overridden
    }

    const theirs = nestedFromUI(def, profileValue, HIDDEN)
    const places = differences(def, nestedFromUI(def, value, HIDDEN), theirs)
    if (!places.length) {
        // Hidden secrets may differ
        return holdsMask(def, value) || holdsMask(def, profileValue) ? t.overridden : t.same
    }
    if (places[0]!.length) {
        const names = places.slice(0, MAX_PLACES).map(place => place.join(' › ')).join(', ')
        const more = places.length - MAX_PLACES

        return more > 0 ? formatText(t.differsInMore, {names, more}) : formatText(t.differsIn, {names})
    }
    const text = isLarge(def) || def.sensitive || theirs === null ? '' : simpleText(def, theirs)

    return text && text.length <= MAX_VALUE_LENGTH ? formatText(t.differsFrom, {value: text}) : t.differs
}
