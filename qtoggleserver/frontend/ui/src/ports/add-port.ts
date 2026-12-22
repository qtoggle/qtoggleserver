import type {SlaveDevice} from '@/api/types'
import {RESERVED_NAMES} from '@/attrdefs/device'
import {strings} from '@/strings'
import {formatText} from '@/utils/format'

/** As the server checks it: up to 256 characters. */
const VALID_ID_RE = /^[_a-zA-Z][_a-zA-Z0-9.-]{0,255}$/

export interface NewPort {
    id: string
    type: 'boolean' | 'number'
    min?: number | null
    max?: number | null
    integer?: boolean
    step?: number | null
}

/** An error message for a bad id, or null. On the main device, `<slave name>.` is reserved for that slave's ports. */
export function validateId(id: string, onMain: boolean, slaves: Record<string, SlaveDevice>): string | null {
    if (!VALID_ID_RE.test(id)) {
        return strings.ports.add.invalidId
    }
    if (RESERVED_NAMES.includes(id)) {
        return strings.ports.add.reservedId
    }
    const dot = id.indexOf('.')
    const slave = onMain && dot >= 0 ? slaves[id.slice(0, dot)] : null
    return slave ? formatText(strings.ports.add.slaveId, {device: slave.name}) : null
}

/** Whether the step field applies: only to a number with a minimum, as in the old UI. */
export function stepVisible(port: Pick<NewPort, 'type' | 'min'>): boolean {
    return port.type === 'number' && port.min != null
}

/** The request body; number-only fields are sent only for numbers, and empty ones are left out. */
export function newPortBody(port: NewPort): Record<string, unknown> {
    const body: Record<string, unknown> = {id: port.id, type: port.type}
    if (port.type === 'number') {
        if (port.min != null) {
            body.min = port.min
        }
        if (port.max != null) {
            body.max = port.max
        }
        if (port.integer != null) {
            body.integer = port.integer
        }
        if (port.step != null && stepVisible(port)) {
            body.step = port.step
        }
    }
    return body
}
