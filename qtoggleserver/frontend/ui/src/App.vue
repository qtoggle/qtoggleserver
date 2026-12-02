<script setup lang="ts">
import {ref, watch} from 'vue'
import {RouterView, useRoute, useRouter} from 'vue-router'

import {AccessLevel} from '@/api/access'
import AppLayout from '@/components/AppLayout.vue'
import {useEventToasts} from '@/notifications/use-notifications'
import {useDataStore} from '@/stores/data'
import {useSessionStore} from '@/stores/session'
import {strings} from '@/strings'

const session = useSessionStore()
const data = useDataStore()
const route = useRoute()
const router = useRouter()

// Until the first navigation is done, the route is a placeholder that would show "not authorized" for a moment.
const routerReady = ref(false)
void router.isReady().then(() => {
    routerReady.value = true
})
const toast = useToast()
useEventToasts()

watch(() => session.startError, (error) => {
    if (error) {
        toast.add({title: strings.login.authFailed, description: error.pretty, color: 'error'})
    }
})

// Once per page load, as in the old UI.
const stopPasswordCheck = watch(() => data.loaded && data.mainDevice, (device) => {
    if (!device || session.accessLevel < AccessLevel.Admin) {
        return
    }

    stopPasswordCheck()
    if (!device.admin_password) {
        toast.add({
            title: strings.adminPasswordWarning,
            color: 'warning',
            icon: 'i-lucide-triangle-alert',
            actions: [{label: strings.sections.settings, to: '/settings'}]
        })
    }
})
</script>

<template>
    <UApp>
        <div
            v-if="!session.ready || !routerReady"
            class="flex min-h-screen items-center justify-center gap-2 text-muted"
        >
            <UIcon name="i-lucide-loader-circle" class="animate-spin" />
            {{ strings.login.authenticating }}
        </div>
        <RouterView v-else-if="route.meta.public" />
        <AppLayout v-else />
    </UApp>
</template>
