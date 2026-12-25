import type {Ref} from 'vue'
import {ref} from 'vue'

import type {Driver} from '@/api/endpoints'
import {useErrorToast} from '@/utils/use-error-toast'

/** The available drivers, or null until they are loaded. If that fails, drivers can still be given by their path. */
export function useDrivers(
    load: () => Promise<Driver[]>
): {drivers: Ref<Driver[] | null>, reload: () => Promise<void>} {
    const drivers = ref<Driver[] | null>(null)
    const showError = useErrorToast()

    async function reload(): Promise<void> {
        try {
            drivers.value = await load()
        }
        catch (e) {
            showError(e)
            drivers.value ??= []
        }
    }

    void reload()

    return {drivers, reload}
}
