import type {Ref} from 'vue'
import {ref} from 'vue'

import {getPeripheralDrivers} from '@/api/endpoints'
import type {PeripheralDriver} from '@/api/endpoints'
import {useErrorToast} from '@/utils/use-error-toast'

/** The available drivers, or null until they are loaded. If that fails, drivers can still be given by their path. */
export function usePeripheralDrivers(): {drivers: Ref<PeripheralDriver[] | null>, reload: () => Promise<void>} {
    const drivers = ref<PeripheralDriver[] | null>(null)
    const showError = useErrorToast()

    async function reload(): Promise<void> {
        try {
            drivers.value = await getPeripheralDrivers()
        }
        catch (e) {
            showError(e)
            drivers.value ??= []
        }
    }

    void reload()

    return {drivers, reload}
}
