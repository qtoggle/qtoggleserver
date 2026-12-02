// The stored sequence of `SequencePushButton`.
import type {PortValue} from '@/api/types'

import {cfgNumber} from './config'

export interface Sequence {
    values: PortValue[]
    /** Milliseconds after each value. */
    delays: number[]
    /** How many times to play it; 0 means forever, as the API's `repeat`. */
    repeat: number
}

/** The stored sequence, or null when it can't be played: empty, or values and delays of different lengths. */
export function sequenceConfig(config: Record<string, unknown> | undefined): Sequence | null {
    const values = Array.isArray(config?.values) ? config.values as unknown[] : []
    const delays = Array.isArray(config?.delays) ? config.delays as unknown[] : []
    if (!values.length || values.length !== delays.length ||
        !values.every(v => typeof v === 'boolean' || typeof v === 'number') ||
        !delays.every(d => typeof d === 'number')) {
        return null
    }

    return {values: values as PortValue[], delays: delays as number[], repeat: cfgNumber(config, 'repeatCount', 1)}
}
