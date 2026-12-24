import type {ComputedRef, InjectionKey, Ref} from 'vue'
import {computed, provide, ref} from 'vue'

import type {EntryPath, PathStep} from '@/attrdefs/entries'
import {changeAt, followPath} from '@/attrdefs/entries'
import type {MapEntry} from '@/attrdefs/nested'
import type {Attrdefs, FieldErrors} from '@/attrdefs/types'

/** Shows an entry of a list or a map in the dialog of the form. */
export const OPEN_ENTRY: InjectionKey<(path: EntryPath) => void> = Symbol('open-entry')

/** What a form edits, as its fields hold it. */
interface FormState {
    defs: () => Attrdefs
    values: () => Record<string, unknown>
    errors: () => Record<string, FieldErrors>
    update: (name: string, value: unknown) => void
}

/** What an `EntryDialog` needs. */
interface EntryDialogState {
    open: Ref<boolean>
    steps: ComputedRef<PathStep[] | null>
    show: (path: EntryPath) => void
    change: (path: EntryPath, change: Partial<MapEntry>) => void
}

/** Lets the fields of a form open their entries in its dialog. */
export function useEntryDialog({defs, values, errors, update}: FormState): EntryDialogState {
    const open = ref(false)
    // It stays while the dialog closes, so that the dialog doesn't go blank.
    const path = ref<EntryPath>([])
    const steps = computed(() => followPath(defs(), values(), errors(), path.value))

    function show(to: EntryPath): void {
        path.value = to
        open.value = true
    }

    function change([name, ...rest]: EntryPath, value: Partial<MapEntry>): void {
        const def = defs()[name ?? '']
        if (def) {
            update(String(name), changeAt(def, values()[name!], rest, value))
        }
    }

    provide(OPEN_ENTRY, show)

    return {open, steps, show, change}
}
