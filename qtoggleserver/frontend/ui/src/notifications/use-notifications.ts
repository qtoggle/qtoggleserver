import {onUnmounted} from 'vue'

import {useDataStore} from '@/stores/data'
import {subscribeBeforeApply} from '@/sync'

import {describeEvents} from './describe'

/** Show toasts for server events. Call once, from a component inside `UApp`. */
export function useEventToasts(): void {
    const toast = useToast()
    const data = useDataStore()

    const unsubscribe = subscribeBeforeApply((events) => {
        for (const message of describeEvents(events, data.ports, data.slaves)) {
            toast.add({title: message.text, color: message.type})
        }
    })
    onUnmounted(unsubscribe)
}
