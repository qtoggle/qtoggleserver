import type {InjectionKey} from 'vue'

import type {EntryPath} from '@/attrdefs/entries'

/** Shows an entry of a list or a map in the side panel of the form. */
export const OPEN_ENTRY: InjectionKey<(path: EntryPath) => void> = Symbol('open-entry')
