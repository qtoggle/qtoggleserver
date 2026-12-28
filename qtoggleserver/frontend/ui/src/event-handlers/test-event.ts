import type {DriverProfile, EventHandler, Port} from '@/api/types'

interface PortFilter {
    id?: string | string[]
    value?: unknown
    value_transition?: {from?: unknown, to?: unknown} | null
}

/** What the filter of a handler says about ports. Its profile may give the filter. */
function portFilter({params}: EventHandler, profile?: DriverProfile): PortFilter {
    const filter = {...profile?.params, ...params}.filter as {port?: PortFilter | null} | null | undefined

    return filter?.port ?? {}
}

/** The ids of the ports that a handler waits for, or none if any port will do. */
export function testPortIds(handler: EventHandler, profile?: DriverProfile): string[] {
    return [portFilter(handler, profile).id ?? []].flat()
}

function otherNumber({value, choices, step, min, max}: Port): number {
    if (choices?.length) {
        return (choices.find(choice => choice.value !== value) ?? choices[0]!).value
    }
    if (typeof value !== 'number') {
        return min ?? 0
    }
    const by = step || 1
    const other = max == null || value + by <= max ? value + by : value - by

    return Number(other.toPrecision(12)) // without float noise
}

/** The value to test with: the first one that the filter accepts, else one that the port doesn't have now. */
export function testValue(port: Port, handler: EventHandler, profile?: DriverProfile): boolean | number {
    const {value, value_transition: transition} = portFilter(handler, profile)
    const accepted = [value, transition?.to].flat().find(v => typeof v === port.type)
    if (accepted !== undefined) {
        return accepted as boolean | number
    }
    if (port.type === 'boolean') {
        return typeof transition?.from === 'boolean' ? !transition.from : !port.value
    }

    return otherNumber(port)
}
