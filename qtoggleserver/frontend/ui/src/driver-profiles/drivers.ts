import type {Ref} from 'vue'
import {computed} from 'vue'

import {getPeripheralDrivers} from '@/api/endpoints'
import type {Driver} from '@/api/endpoints'
import type {DriverProfileKind} from '@/api/types'
import {useDrivers} from '@/drivers/drivers'
import {useHandlerDrivers} from '@/event-handlers/drivers'

import {withOptionalParams} from './driver-profiles'

/** The drivers that profiles of a kind can be for, or null until they are loaded. */
export function useProfileDrivers(
    kind: DriverProfileKind
): {drivers: Readonly<Ref<Driver[] | null>>, reload: () => Promise<void>} {
    const {drivers, reload} = kind === 'peripheral' ? useDrivers(getPeripheralDrivers) : useHandlerDrivers()

    return {drivers: computed(() => drivers.value && withOptionalParams(drivers.value)), reload}
}
