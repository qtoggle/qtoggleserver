// Value and color rules of the `RadioButtons` widget, apart from its template so they can be tested.
import type {PortValue} from '@/api/types'
import {DEFAULT_COLOR} from '@/dashboard/colors'

import {cfgBoolean, cfgNumber, cfgString} from './config'

type Config = Record<string, unknown> | undefined

export interface RadioButton {
    value: number
    label: string
    color: string
}

/** The old UI shows at least two buttons, both with value 0, when nothing is stored. */
const DEFAULT_BUTTONS: RadioButton[] = [{value: 0, label: '', color: ''}, {value: 0, label: '', color: ''}]

/** The buttons from the stored parallel arrays `values`, `labels` and `colors`. */
export function radioButtons(config: Config): RadioButton[] {
    const values = config?.values
    if (!Array.isArray(values) || !values.length) {
        return DEFAULT_BUTTONS.map(b => ({...b}))
    }

    const labels = Array.isArray(config?.labels) ? config.labels as unknown[] : []
    const colors = Array.isArray(config?.colors) ? config.colors as unknown[] : []

    return values.map((value, i) => ({
        value: typeof value === 'number' ? value : 0,
        label: typeof labels[i] === 'string' ? labels[i] : '',
        color: typeof colors[i] === 'string' ? colors[i] : ''
    }))
}

/** The index of the button whose value equals the port value, or -1. */
export function activeRadioIndex(buttons: RadioButton[], value: PortValue | null | undefined): number {
    return value == null ? -1 : buttons.findIndex(b => b.value === value)
}

/** The inactive color is null when unset, meaning the idle handle color; the old default gray counts as unset. */
export function radioColors(config: Config, button: RadioButton): {normal: string | null, active: string} {
    const separate = cfgBoolean(config, 'separateColors')
    const stored = cfgString(config, 'normalColor')
    const normal = stored && stored !== '@gray-color' ? stored : null
    const shared = cfgString(config, 'activeColor') || DEFAULT_COLOR

    return {normal, active: separate ? button.color : shared}
}

/** Cells per button in new widgets, each way. */
export const NEW_RADIO_BUTTON_SIZE = 2

/** Cells per button, each way. Widgets saved without it keep the old one cell. */
export function radioButtonSize(config: Config): number {
    return Math.max(1, Math.round(cfgNumber(config, 'buttonSize', 1)))
}

/** The widget size in cells: a row of buttons, or a column when vertical. */
export function radioSize(config: Config): {width: number, height: number} {
    const count = radioButtons(config).length
    const size = radioButtonSize(config)

    return cfgBoolean(config, 'vertical') ? {width: size, height: count * size} : {width: count * size, height: size}
}
