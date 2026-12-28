import type {Ref} from 'vue'
import {computed} from 'vue'

import {getEventHandlerDrivers} from '@/api/endpoints'
import type {Driver} from '@/api/endpoints'
import type {AttrChoice} from '@/attrdefs/types'
import {useDrivers} from '@/drivers/drivers'
import {peripheralLabel} from '@/peripherals/peripherals'
import {collator} from '@/ports/devices'
import {usePortChoices} from '@/ports/port-choices'
import {useDataStore} from '@/stores/data'

import {withFilterChoices} from './event-handlers'

function namedChoice(value: string, label: string): AttrChoice {
    return {value, display_name: label, id: label === value ? undefined : value, phrase: `${label} ${value}`}
}

function sortedChoices(choices: AttrChoice[]): string {
    return JSON.stringify(choices.sort((a, b) => collator.compare(a.phrase!, b.phrase!)))
}

/** The available drivers, or null until they are loaded. Their filters offer what this device has. */
export function useHandlerDrivers(): {drivers: Readonly<Ref<Driver[] | null>>, reload: () => Promise<void>} {
    const data = useDataStore()
    const {drivers, reload} = useDrivers(getEventHandlerDrivers)

    const portChoices = usePortChoices()
    // Texts stay the same while only the values of ports change, so the form isn't disturbed
    const ports = computed(() => JSON.stringify(
        portChoices.value.map(({label, ...choice}): AttrChoice => ({...choice, display_name: label}))
    ))
    const devices = computed(() => sortedChoices(
        Object.values(data.slaves).map(({name, attrs}) => namedChoice(name, attrs?.display_name as string || name))
    ))
    const peripherals = computed(() => sortedChoices(
        Object.values(data.peripherals).map(p => namedChoice(p.id, peripheralLabel(p)))
    ))
    const withChoices = computed(() => drivers.value && withFilterChoices(
        drivers.value, JSON.parse(ports.value) as AttrChoice[], JSON.parse(devices.value) as AttrChoice[],
        JSON.parse(peripherals.value) as AttrChoice[]
    ))

    return {drivers: withChoices, reload}
}
