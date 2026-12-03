// The config a newly picked port fills in, by widget, as in the old forms.
import type {Port} from '@/api/types'

export function analogFromPort(port: Port): Record<string, unknown> {
    return {unit: port.unit ?? '', min: port.min ?? 0, max: port.max ?? 100}
}

export function incDecFromPort(port: Port): Record<string, unknown> {
    return {min: port.min ?? 0, max: port.max ?? 100}
}

export function textIndicatorFromPort(port: Port): Record<string, unknown> {
    return {unit: port.unit ?? ''}
}

/** Chart limits stay empty (automatic) when the port has none. */
export function historyChartFromPort(port: Port): Record<string, unknown> {
    return {unit: port.unit ?? '', min: port.min ?? null, max: port.max ?? null}
}
