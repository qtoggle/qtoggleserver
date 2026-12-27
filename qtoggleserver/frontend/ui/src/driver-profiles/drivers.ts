import type {Ref} from 'vue'
import {computed} from 'vue'

import {getPeripheralDrivers} from '@/api/endpoints'
import type {Driver} from '@/api/endpoints'
import type {DriverProfileKind} from '@/api/types'
import {useDrivers} from '@/drivers/drivers'
import type {ProfiledDriver} from '@/drivers/form'
import {useHandlerDrivers} from '@/event-handlers/drivers'
import {useDataStore} from '@/stores/data'

import {withOptionalParams, withProfiles} from './driver-profiles'

/** Drivers, or null until they are loaded. */
interface LoadedDrivers<D extends Driver> {
    drivers: Readonly<Ref<D[] | null>>
    reload: () => Promise<void>
}

function useDriversOf(kind: DriverProfileKind): LoadedDrivers<Driver> {
    return kind === 'peripheral' ? useDrivers(getPeripheralDrivers) : useHandlerDrivers()
}

/** The drivers that peripherals or event handlers can use, with their profiles. */
export function useInstanceDrivers(kind: DriverProfileKind): LoadedDrivers<ProfiledDriver> {
    const data = useDataStore()
    const {drivers, reload} = useDriversOf(kind)
    const profiles = computed(() => Object.values(data.driverProfiles[kind]))

    return {drivers: computed(() => drivers.value && withProfiles(drivers.value, profiles.value)), reload}
}

/** The drivers that profiles of a kind can be for. */
export function useProfileDrivers(kind: DriverProfileKind): LoadedDrivers<Driver> {
    const {drivers, reload} = useDriversOf(kind)

    return {drivers: computed(() => drivers.value && withOptionalParams(drivers.value)), reload}
}
