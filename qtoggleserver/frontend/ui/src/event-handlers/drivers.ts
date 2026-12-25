import type {Ref} from 'vue'
import {computed} from 'vue'

import {getEventHandlerDrivers} from '@/api/endpoints'
import type {Driver} from '@/api/endpoints'
import type {AttrChoice} from '@/attrdefs/types'
import {useDrivers} from '@/drivers/drivers'
import {collator} from '@/ports/devices'
import {useDataStore} from '@/stores/data'

import {withFilterChoices} from './event-handlers'

/** The choices as a text, which stays the same while only the values of ports change, so the form isn't disturbed. */
function choicesKey(items: {id: string, name: string | undefined}[]): string {
    const choices = items
        .map(({id, name}) => ({value: id, display_name: name ? `${name} (${id})` : id}))
        .sort((a, b) => collator.compare(a.display_name, b.display_name))

    return JSON.stringify(choices)
}

/** The available drivers, or null until they are loaded. Their filters offer the ports and devices of this device. */
export function useHandlerDrivers(): {drivers: Readonly<Ref<Driver[] | null>>, reload: () => Promise<void>} {
    const data = useDataStore()
    const {drivers, reload} = useDrivers(getEventHandlerDrivers)

    const ports = computed(() => choicesKey(
        Object.values(data.ports).map(port => ({id: port.id, name: port.display_name as string | undefined}))
    ))
    const devices = computed(() => choicesKey(
        Object.values(data.slaves)
            .map(({name, attrs}) => ({id: name, name: attrs?.display_name as string | undefined}))
    ))
    const withChoices = computed(() => drivers.value && withFilterChoices(
        drivers.value, JSON.parse(ports.value) as AttrChoice[], JSON.parse(devices.value) as AttrChoice[]
    ))

    return {drivers: withChoices, reload}
}
