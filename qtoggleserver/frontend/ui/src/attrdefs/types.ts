import type {MeterKind} from '@/devices/stats'

export type AttrType = 'boolean' | 'number' | 'string' | 'flags'

export interface AttrChoice {
    value: number | string
    display_name?: string
}

export interface TickMark {
    value: number
    label: string
}

/** What the API sends in `definitions`, what the standard definitions use, and a few UI-only extras. */
export interface Attrdef {
    display_name?: string
    description?: string
    type?: AttrType
    modifiable?: boolean
    required?: boolean
    unit?: string
    /** The group of fields this one belongs to; consecutive fields of the same group form a form section. */
    section?: string
    order?: number
    min?: number
    max?: number
    integer?: boolean
    step?: number
    choices?: AttrChoice[]
    /** With `choices`, also allows typing a value that is not among them. */
    allowCustom?: boolean
    /** Standard definitions are known; others come after them, in the `other` section. */
    known?: boolean
    standard?: boolean
    optional?: boolean
    /** Shown even when the device does not report the attribute. */
    common?: boolean
    showAnyway?: boolean | ((attrs: Record<string, unknown>, defs: Attrdefs) => boolean)

    /** The field kind: `buttons` is an Off/On pair for a boolean; `network` and `wifi` edit those settings. */
    widget?: 'text' | 'textarea' | 'password' | 'slider' | 'buttons' | 'network' | 'wifi'
    /** A field that edits these attributes together: its `valueFromUI` gives them as an object, sent as they are. */
    covers?: string[]
    /** Read-only data a field shows beside its value, such as the network settings in use. */
    context?: Record<string, unknown>
    /** The values a slider steps through; without it, they come from `min`, `max` and `step`. */
    ticks?: TickMark[]
    /** Shows a read-only number as a meter, a dot or a signal glyph, depending on the value. */
    meter?: MeterKind
    pattern?: RegExp
    placeholder?: string
    /** Changing the attribute makes the device reconnect, so the user must confirm it. */
    reconnect?: boolean
    maxLength?: number
    valueToUI?: (value: unknown) => unknown
    valueFromUI?: (value: unknown) => unknown
    /** Returns an error message, or null when the value is fine. */
    validate?: (value: unknown, values: Record<string, unknown>) => string | null
    /** Returns a warning to show next to the value, or null. */
    checkWarning?: (value: unknown) => string | null
}

export type Attrdefs = Record<string, Attrdef>

/** A definition with its name, in display order. */
export interface OrderedAttrdef {
    name: string
    def: Attrdef
}
