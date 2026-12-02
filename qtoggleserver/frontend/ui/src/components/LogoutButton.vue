<script setup lang="ts">
import {computed, ref} from 'vue'

import {AccessLevel} from '@/api/access'
import {uiBase} from '@/config'
import {useSessionStore} from '@/stores/session'
import {strings} from '@/strings'

const session = useSessionStore()
const busy = ref(false)

// The key's color shows the access level, as in the old UI.
const color = computed(() => {
    switch (session.accessLevel) {
        case AccessLevel.Admin:
            return 'error'
        case AccessLevel.Normal:
            return 'primary'
        default:
            return 'neutral'
    }
})

async function logout(): Promise<void> {
    busy.value = true
    await session.logout()
    // A full reload leaves no state of the old session behind.
    window.location.assign(uiBase)
}
</script>

<template>
    <UButton
        icon="i-lucide-key-round"
        :color="color"
        variant="ghost"
        :label="strings.login.logout"
        :title="session.username ?? undefined"
        :loading="busy"
        data-testid="logout"
        @click="logout"
    />
</template>
