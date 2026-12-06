import {onUnmounted, watch} from 'vue'
import {useRouter} from 'vue-router'

/** How long to wait for the server to announce a new item, in milliseconds. */
const OPEN_TIMEOUT = 10 * 1000

/** Go to a new item's page once `exists` says it is in the store: its add event may come after the API answer. */
export function useOpenWhenLoaded(
    exists: (key: string) => boolean, path: (key: string) => string
): (key: string) => void {
    const router = useRouter()
    let stopWaiting: (() => void) | null = null

    onUnmounted(() => stopWaiting?.())

    return (key) => {
        stopWaiting?.()
        const open = (): void => {
            stopWaiting?.()
            void router.push(path(key))
        }
        if (!key) {
            return
        }
        if (exists(key)) {
            open()
            return
        }
        const stopWatch = watch(() => exists(key), (found) => {
            if (found) {
                open()
            }
        })
        const timer = setTimeout(() => stopWaiting?.(), OPEN_TIMEOUT)
        stopWaiting = () => {
            stopWatch()
            clearTimeout(timer)
            stopWaiting = null
        }
    }
}
