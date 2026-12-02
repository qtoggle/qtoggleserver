<script setup lang="ts">
import {computed, ref, watch} from 'vue'
import {RouterView, useRoute, useRouter} from 'vue-router'

import {AccessLevel} from '@/api/access'
import LogoutButton from '@/components/LogoutButton.vue'
import {requiredLevel} from '@/router/access'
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

const authorized = computed(() => route.meta.public || session.accessLevel >= requiredLevel(route))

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
        toast.add({title: strings.adminPasswordWarning, color: 'warning', icon: 'i-lucide-triangle-alert'})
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
        <template v-else>
            <header v-if="session.accessLevel > AccessLevel.None" class="flex justify-end p-2">
                <LogoutButton />
            </header>
            <RouterView v-if="authorized" />
            <UContainer v-else class="py-16 text-center text-muted" data-testid="not-authorized">
                {{ strings.notAuthorized }}
            </UContainer>
        </template>
    </UApp>
</template>
