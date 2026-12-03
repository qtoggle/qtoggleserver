import type {Port} from '@/api/types'
import {strings} from '@/strings'

export const DEFAULT_FILTER = 'all'

export interface FilterChoice {
    value: string
    label: string
    /** Missing for the default choice, which matches everything. */
    test?: (port: Port) => boolean
}

export interface PortFilter {
    name: string
    label: string
    choices: FilterChoice[]
}

const all = {value: DEFAULT_FILTER, label: strings.ports.filters.all}

// Only virtual ports report `virtual`, so `!port.virtual` means "real". Only an enabled port has a meaningful online
// state: a disabled peripheral or slave port reports `online: false` while a disabled virtual port omits `online`
// entirely, so both online choices require `enabled` and a disabled port shows up under "All" alone. That matches
// the status dot, which a disabled port doesn't get.
export const PORT_FILTERS: PortFilter[] = [
    {
        name: 'online',
        label: strings.ports.filters.online,
        choices: [
            {value: 'offline', label: strings.ports.filters.offline,
                test: port => port.enabled && port.online === false},
            {value: 'online', label: strings.ports.filters.onlineChoice,
                test: port => port.enabled && port.online !== false},
            all
        ]
    },
    {
        name: 'enabled',
        label: strings.ports.filters.enabled,
        choices: [
            {value: 'disabled', label: strings.ports.filters.disabledChoice, test: port => !port.enabled},
            {value: 'enabled', label: strings.ports.filters.enabledChoice, test: port => port.enabled},
            all
        ]
    },
    {
        name: 'type',
        label: strings.ports.filters.type,
        choices: [
            {value: 'boolean', label: strings.ports.filters.boolean, test: port => port.type === 'boolean'},
            {value: 'number', label: strings.ports.filters.number, test: port => port.type === 'number'},
            all
        ]
    },
    {
        name: 'writable',
        label: strings.ports.filters.writable,
        choices: [
            {value: 'read-only', label: strings.ports.filters.readOnly, test: port => !port.writable},
            {value: 'writable', label: strings.ports.filters.writableChoice, test: port => port.writable},
            all
        ]
    },
    {
        name: 'virtual',
        label: strings.ports.filters.virtual,
        choices: [
            {value: 'virtual', label: strings.ports.filters.virtualChoice, test: port => !!port.virtual},
            {value: 'real', label: strings.ports.filters.real, test: port => !port.virtual},
            all
        ]
    }
]

export function filterPref(filter: PortFilter): string[] {
    return ['ports', `filter_${filter.name}`]
}

/** Filter values by filter name; unknown or missing values count as the default. */
export type FilterValues = Record<string, unknown>

export function filterPorts(ports: Port[], values: FilterValues): Port[] {
    return PORT_FILTERS.reduce((result, filter) => {
        const choice = filter.choices.find(c => c.value === values[filter.name])
        return choice?.test ? result.filter(choice.test) : result
    }, ports)
}

/** How many filters are set to something other than the default. */
export function activeFilterCount(values: FilterValues): number {
    return PORT_FILTERS.filter(f => f.choices.some(c => c.test && c.value === values[f.name])).length
}
