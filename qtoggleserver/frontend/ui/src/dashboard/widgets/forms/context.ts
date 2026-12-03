import type {InjectionKey, WritableComputedRef} from 'vue'
import {computed} from 'vue'

import type {Port} from '@/api/types'

/** Given by the config form to its port fields, so picking a port can fill in the label and other fields. */
export const PORT_PICKED: InjectionKey<(port: Port) => void> = Symbol('port-picked')

/** One config field, read like the widgets read it: values of another type give `fallback`. */
export function configRef<T extends string | number | boolean>(
    config: () => Record<string, unknown>, key: string, fallback: T
): WritableComputedRef<T> {
    return computed({
        get: () => {
            const value = config()[key]
            return (typeof value === typeof fallback && !Number.isNaN(value) ? value : fallback) as T
        },
        // Changed in place, so two changes in one tick both stick.
        set: (value) => {
            config()[key] = value ?? fallback
        }
    })
}
