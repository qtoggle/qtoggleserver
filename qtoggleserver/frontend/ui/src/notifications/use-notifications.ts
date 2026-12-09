import {onUnmounted} from 'vue'
import {useRoute} from 'vue-router'

import {sessionId} from '@/api/client'

import {useDataStore} from '@/stores/data'
import {subscribeBeforeApply} from '@/sync'
import {strings} from '@/strings'
import {formatText} from '@/utils/format'

import {describeEvents, type EventMessage} from './describe'

/** Routes that show the dashboard; `home` does when there's no default panel. */
const DASHBOARD_ROUTES = new Set(['home', 'dashboard', 'dashboard-path'])

/** Nuxt UI's default toast duration. */
const TOAST_DURATION = 5000

interface OpenGroup {
    toastId: string
    ids: Set<string>
    updates: number
}

/** Show toasts for server events. Call once, from a component inside `UApp`. */
export function useEventToasts(): void {
    const toast = useToast()
    const data = useDataStore()
    const route = useRoute()

    // The server may spread one change, such as a slave's ports going away, over several batches.
    const openGroups = new Map<string, OpenGroup>()

    function show(message: EventMessage): void {
        const group = message.group
        const open = group && openGroups.get(group.key)
        if (!group || !open || !toast.toasts.value.some(t => t.id === open.toastId && t.open)) {
            const id = String(toast.add({title: message.text, color: message.type}).id)
            if (group) {
                openGroups.set(group.key, {toastId: id, ids: new Set(group.ids), updates: 0})
            }
            return
        }

        group.ids.forEach(id => open.ids.add(id))
        open.updates++
        // Same id: Nuxt UI updates the toast in place. Its timer only restarts when the duration changes.
        toast.add({
            id: open.toastId,
            title: open.ids.size > 1 ? formatText(group.many, {count: open.ids.size}) : message.text,
            color: message.type,
            duration: TOAST_DURATION - open.updates % 2
        })
    }

    const unsubscribe = subscribeBeforeApply((events) => {
        describeEvents(events, data.ports, data.slaves, data.peripherals).forEach(show)

        // Another client changed the dashboard while it's shown, as in the old UI. Our own saves carry our session id.
        const dashboardChanged = events.some(e => e.type === 'dashboard-update' && e.session_id !== sessionId)
        if (dashboardChanged && DASHBOARD_ROUTES.has(String(route.name))) {
            toast.add({title: strings.dashboard.changed, color: 'info'})
        }
    })
    onUnmounted(unsubscribe)
}
