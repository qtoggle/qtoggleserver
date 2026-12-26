import type {MeterKind} from '@/devices/stats'

export type AttrType = 'boolean' | 'number' | 'string' | 'list' | 'object' | 'union'

/** What a picker with a search shows and finds, besides the label of a choice. */
export interface ChoiceDetails {
    /** A second line, such as where a port belongs. */
    description?: string
    /** Shown in full, also when the picker is closed, for labels that don't say enough. */
    id?: string
    /** The searched text, if not only the label. */
    phrase?: string
}

export interface AttrChoice extends ChoiceDetails {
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
    /** The value may be null, which means that there is none. */
    nullable?: boolean
    /** The server tells only whether the value is set, and never what it is. */
    sensitive?: boolean
    /** For object properties: the key must be there. */
    required?: boolean
    /** For object properties: what the server uses when the key is missing. */
    default?: unknown
    /** For object properties: what the field holds when the key is missing, and something else gives the value. */
    inherited?: {value: unknown}
    unit?: string
    /** The name of the group the field shows in, such as "Network"; names match without regard to case. */
    group?: string
    order?: number
    min?: number
    max?: number
    integer?: boolean
    step?: number
    choices?: AttrChoice[]
    /** Values that are not accepted. */
    exclude?: (number | string)[]
    /** What each item of a list must match. */
    items?: Attrdef
    /** No two items of a list may be equal. */
    unique?: boolean
    /** The keys of an object with fixed keys. */
    properties?: Attrdefs
    /** What each value of an object with free keys must match. */
    values?: Attrdef
    /** With `values`, what each key must match. */
    keys?: Attrdef
    /** The definitions that a value of a union may match. */
    variants?: Attrdef[]
    /** With `choices`, also allows typing a value that is not among them. */
    allowCustom?: boolean
    standard?: boolean
    /** Shown even when the device does not report the attribute. */
    common?: boolean
    showAnyway?: boolean | ((attrs: Record<string, unknown>, defs: Attrdefs) => boolean)

    /** The field kind: `buttons` is an Off/On pair for a boolean; `network` and `wifi` edit those settings. */
    widget?: 'text' | 'textarea' | 'password' | 'number' | 'slider' | 'buttons' | 'network' | 'wifi'
    /** A field that edits these attributes together: its `valueFromUI` gives them as an object, sent as they are. */
    covers?: string[]
    /** Read-only data a field shows beside its value, such as the network settings in use. */
    context?: Record<string, unknown>
    /** The values a slider steps through; without it, they come from `min`, `max` and `step`. */
    ticks?: TickMark[]
    /** Shows a read-only number as a meter, a dot or a signal glyph, depending on the value. */
    meter?: MeterKind
    /** A regular expression the text must match; anchor it with ^ and $ to match the whole text. */
    pattern?: string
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

/** What is wrong with a value: its own error, and those of what it holds, by property name or index. */
export interface FieldErrors {
    message?: string
    inside?: Record<string, FieldErrors>
}
