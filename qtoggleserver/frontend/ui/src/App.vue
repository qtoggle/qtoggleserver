<script setup lang="ts">
import {useEventListener} from '@vueuse/core'
import {ref, watch, watchEffect} from 'vue'
import {RouterView, useRoute, useRouter} from 'vue-router'

import {AccessLevel} from '@/api/access'
import {isSmallScreen} from '@/client-settings'
import AppLayout from '@/components/AppLayout.vue'
import ConfirmDialog from '@/components/ConfirmDialog.vue'
import {config} from '@/config'
import {useEventToasts} from '@/notifications/use-notifications'
import {applyUpdate, install, installAvailable, updateAvailable} from '@/pwa'
import {useDataStore} from '@/stores/data'
import {useSessionStore} from '@/stores/session'
import {strings} from '@/strings'
import {currentPageTitle} from '@/utils/page-crumbs'
import {windowTitle} from '@/utils/page-title'
import {TOASTER_PROPS, useToastTimers} from '@/utils/toast-timers'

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
useToastTimers()

watchEffect(() => {
    document.title = windowTitle(config.display_name, currentPageTitle() ?? (route.meta.title as string | undefined))
})

// As in the old UI, the browser asks before leaving while a change is not saved yet.
useEventListener(window, 'beforeunload', (event) => {
    if (data.flushSaves()) {
        event.preventDefault()
    }
})

watch(() => session.startError, (error) => {
    if (error) {
        toast.add({title: strings.login.authFailed, description: error.pretty, color: 'error'})
    }
})

// Once per page load, as in the old UI. A snapshot may be older than a password change.
const stopPasswordCheck = watch(() => data.fromServer && data.mainDevice, (device) => {
    if (!device || session.accessLevel < AccessLevel.Admin) {
        return
    }

    stopPasswordCheck()
    if (!device.admin_password) {
        toast.add({
            title: strings.adminPasswordWarning,
            color: 'warning',
            icon: 'i-bi-exclamation-triangle',
            actions: [{label: strings.sections.settings, to: '/settings'}]
        })
    }
})

watch(updateAvailable, (available) => {
    if (available) {
        toast.add({
            title: strings.pwa.updateAvailable,
            icon: 'i-bi-download',
            duration: 0,
            actions: [{label: strings.pwa.reload, onClick: applyUpdate}]
        })
    }
}, {immediate: true})

// Offered once per page load on small screens, as in the old UI; Settings has an install button too.
const stopInstallOffer = watch(installAvailable, (available) => {
    if (available && isSmallScreen()) {
        stopInstallOffer()
        toast.add({
            title: strings.pwa.installPrompt,
            icon: 'i-bi-phone',
            actions: [{label: strings.pwa.install, onClick: () => void install()}]
        })
    }
})
</script>

<template>
    <UApp :toaster="TOASTER_PROPS">
        <div
            v-if="!session.ready || !routerReady"
            class="flex min-h-screen items-center justify-center gap-2 text-muted"
        >
            <UIcon name="i-bi-arrow-repeat" class="animate-spin" />
            {{ strings.login.authenticating }}
        </div>
        <RouterView v-else-if="route.meta.public" />
        <AppLayout v-else />
        <ConfirmDialog />
    </UApp>
</template>
