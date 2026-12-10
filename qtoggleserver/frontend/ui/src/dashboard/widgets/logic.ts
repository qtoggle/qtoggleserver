// Value rules of the simple widgets, kept apart from their templates so they can be tested.
import type {Port, PortValue} from '@/api/types'
import {DEFAULT_COLOR} from '@/dashboard/colors'

import {cfgBoolean, cfgNumber, cfgString} from './config'

type Config = Record<string, unknown> | undefined

/** `OnOffButton`: on, off, or null when unknown or (for numbers) neither the on nor the off value. */
export function onOffButtonState(port: Port | null, config: Config): boolean | null {
    const value = port?.value
    if (value == null) {
        return null
    }
    if (port?.type === 'number') {
        if (value === cfgNumber(config, 'onValue', 1)) {
            return true
        }
        return value === cfgNumber(config, 'offValue', 0) ? false : null
    }

    return cfgBoolean(config, 'inverted') ? !value : !!value
}

/** `OnOffButton`: the value to write for a state. */
export function onOffButtonValue(port: Port | null, config: Config, on: boolean): PortValue {
    if (port?.type === 'number') {
        return on ? cfgNumber(config, 'onValue', 1) : cfgNumber(config, 'offValue', 0)
    }

    return cfgBoolean(config, 'inverted') ? !on : on
}

/**
 * `OnOffIndicator`: like the button, but a null on or off value means "not the other one", as in the old UI.
 * A missing one gets the button's default.
 */
export function onOffIndicatorState(port: Port | null, config: Config): boolean | null {
    const value = port?.value
    if (value == null) {
        return null
    }
    if (port?.type !== 'number') {
        return cfgBoolean(config, 'inverted') ? !value : !!value
    }

    const onValue = config?.onValue === undefined ? 1 : config.onValue
    const offValue = config?.offValue === undefined ? 0 : config.offValue
    const hasOn = typeof onValue === 'number'
    const hasOff = typeof offValue === 'number'
    if (hasOn && value === onValue) {
        return true
    }
    if (hasOff && value === offValue) {
        return false
    }
    if (!hasOn && hasOff) {
        return true
    }
    if (!hasOff && hasOn) {
        return false
    }

    return null
}

interface CustomValue {
    value: number
    text: string
    color?: string
}

/** `TextIndicator`: what to show and in which color, by the old UI's rules. */
export function textIndicatorDisplay(port: Port | null, config: Config): {text: string, color: unknown} {
    const value = port?.value
    if (port?.type === 'boolean') {
        if (value === true) {
            return {text: cfgString(config, 'trueText', 'On'), color: config?.trueColor ?? DEFAULT_COLOR}
        }
        if (value === false) {
            return {text: cfgString(config, 'falseText', 'Off'), color: config?.falseColor ?? '@disabled-color'}
        }
        return {text: '', color: null}
    }

    let valueText = typeof value === 'number' ? value.toFixed(cfgNumber(config, 'decimals', 0)) : ''
    if (valueText && cfgBoolean(config, 'displayUnit', true)) {
        valueText += cfgString(config, 'unit')
    }

    let text = '{{value}}'
    let color: unknown = config?.color
    const customValues = Array.isArray(config?.customValues) ? config.customValues as CustomValue[] : []
    if (customValues.length) {
        // The first match, else the first entry, as in the old UI.
        const match = customValues.find(c => c.value === value) ?? customValues[0]!
        text = match.text
        color = match.color
    }
    else if (cfgBoolean(config, 'customText')) {
        text = cfgString(config, 'text', '{{value}}')
    }

    return {text: text.replaceAll('{{value}}', valueText), color}
}

/** `PushButton`: the value to write when pressed or released. */
export function pushButtonValue(port: Port | null, config: Config, pressed: boolean): PortValue {
    if (port?.type === 'number') {
        return pressed ? cfgNumber(config, 'pressedValue', 1) : cfgNumber(config, 'releasedValue', 0)
    }

    return cfgBoolean(config, 'inverted') ? !pressed : pressed
}
