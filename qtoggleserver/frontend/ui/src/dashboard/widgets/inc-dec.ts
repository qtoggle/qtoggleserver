import {cfgNumber} from './config'

type Config = Record<string, unknown> | undefined

/** The write rounds to 6 decimals anyway, so more digits are never useful. */
const MAX_DECIMALS = 6

/** How many decimals a step has, such as 1 for 0.1 and 3 for 1.25e-3. */
function decimalsOf(step: number): number {
    const [mantissa = '', exponent = '0'] = String(Math.abs(step)).split('e')
    const fraction = mantissa.split('.')[1]?.length ?? 0

    return Math.min(MAX_DECIMALS, Math.max(0, fraction - Number(exponent)))
}

/**
 * `IncDecButtons`: the value to write after a press, or null when it would not change. An unknown current value
 * counts as the minimum, where the old UI used 0 (and could go out of range).
 */
export function incDecNext(current: number | null, config: Config, direction: 1 | -1): number | null {
    const min = cfgNumber(config, 'min', 0)
    const max = cfgNumber(config, 'max', 100)
    const increment = cfgNumber(config, 'increment', 1)

    const from = current ?? min
    const stepped = Math.min(max, Math.max(min, from + direction * increment))
    // Rounding to the step's decimals stops sums such as 0.1 + 0.2 from drifting.
    const next = Number(stepped.toFixed(decimalsOf(increment)))

    return current != null && next === current ? null : next
}
