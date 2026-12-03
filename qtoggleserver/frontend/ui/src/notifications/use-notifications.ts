import {onUnmounted} from 'vue'
import {useRoute} from 'vue-router'

import {sessionId} from '@/api/client'

import {useDataStore} from '@/stores/data'
import {subscribeBeforeApply} from '@/sync'
import {strings} from '@/strings'

import {describeEvents} from './describe'

/** Routes that show the dashboard; `home` does when there's no default panel. */
const DASHBOARD_ROUTES = new Set(['home', 'dashboard', 'dashboard-path'])

/** Show toasts for server events. Call once, from a component inside `UApp`. */
export function useEventToasts(): void {
    const toast = useToast()
    const data = useDataStore()
    const route = useRoute()

    const unsubscribe = subscribeBeforeApply((events) => {
        for (const message of describeEvents(events, data.ports, data.slaves, data.peripherals)) {
            toast.add({title: message.text, color: message.type})
        }

        // Another client changed the dashboard while it's shown, as in the old UI. Our own saves carry our session id.
        const dashboardChanged = events.some(e => e.type === 'dashboard-update' && e.session_id !== sessionId)
        if (dashboardChanged && DASHBOARD_ROUTES.has(String(route.name))) {
            toast.add({title: strings.dashboard.changed, color: 'info'})
        }
    })
    onUnmounted(unsubscribe)
}
