import type {Ref} from 'vue'
import {computed} from 'vue'

import {getEventHandlerDrivers} from '@/api/endpoints'
import type {Driver} from '@/api/endpoints'
import type {AttrChoice} from '@/attrdefs/types'
import {useDrivers} from '@/drivers/drivers'
import {collator} from '@/ports/devices'
import {usePortChoices} from '@/ports/port-choices'
import {useDataStore} from '@/stores/data'

import {withFilterChoices} from './event-handlers'

/** The available drivers, or null until they are loaded. Their filters offer the ports and devices of this device. */
export function useHandlerDrivers(): {drivers: Readonly<Ref<Driver[] | null>>, reload: () => Promise<void>} {
    const data = useDataStore()
    const {drivers, reload} = useDrivers(getEventHandlerDrivers)

    const portChoices = usePortChoices()
    // Texts stay the same while only the values of ports change, so the form isn't disturbed
    const ports = computed(() => JSON.stringify(
        portChoices.value.map(({label, ...choice}): AttrChoice => ({...choice, display_name: label}))
    ))
    const devices = computed(() => JSON.stringify(
        Object.values(data.slaves)
            .map(({name, attrs}): AttrChoice => {
                const label = attrs?.display_name as string || name

                return {
                    value: name, display_name: label, id: label === name ? undefined : name, phrase: `${label} ${name}`
                }
            })
            .sort((a, b) => collator.compare(a.phrase!, b.phrase!))
    ))
    const withChoices = computed(() => drivers.value && withFilterChoices(
        drivers.value, JSON.parse(ports.value) as AttrChoice[], JSON.parse(devices.value) as AttrChoice[]
    ))

    return {drivers: withChoices, reload}
}
