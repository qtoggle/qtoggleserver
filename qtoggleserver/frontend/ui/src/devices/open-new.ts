import {onUnmounted, watch} from 'vue'
import {useRouter} from 'vue-router'

import {useDataStore} from '@/stores/data'

/** How long to wait for the server to announce a new device, in milliseconds. */
const OPEN_NEW_DEVICE_TIMEOUT = 10 * 1000

/** Go to a device's page once it is in the store: its `slave-device-add` event may come after the API answer. */
export function useOpenNewDevice(): (name: string) => void {
    const data = useDataStore()
    const router = useRouter()
    let stopWaiting: (() => void) | null = null

    onUnmounted(() => stopWaiting?.())

    return (name) => {
        stopWaiting?.()
        const open = (): void => {
            stopWaiting?.()
            void router.push(`/devices/${encodeURIComponent(name)}`)
        }
        if (!name) {
            return
        }
        if (data.slaves[name]) {
            open()
            return
        }
        const stopWatch = watch(() => data.slaves[name], (slave) => {
            if (slave) {
                open()
            }
        })
        const timer = setTimeout(() => stopWaiting?.(), OPEN_NEW_DEVICE_TIMEOUT)
        stopWaiting = () => {
            stopWatch()
            clearTimeout(timer)
            stopWaiting = null
        }
    }
}
