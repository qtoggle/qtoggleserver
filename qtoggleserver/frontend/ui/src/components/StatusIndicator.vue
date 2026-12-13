<script setup lang="ts">
import {computed} from 'vue'

import {useConnectionStore} from '@/stores/connection'
import {strings} from '@/strings'

const connection = useConnectionStore()
const toast = useToast()

const look = computed(() => {
    switch (connection.indicator) {
        case 'disconnected':
            return {icon: 'i-bi-arrow-clockwise', color: 'warning' as const, spin: true}
        case 'error':
            return {icon: 'i-bi-exclamation-circle', color: 'error' as const, spin: false}
        case 'syncing':
            return {icon: 'i-bi-arrow-clockwise', color: 'neutral' as const, spin: true}
        default:
            return null
    }
})

// As in the old UI, clicking shows what the indicator is about.
function explain(): void {
    toast.add({
        title: strings.status[connection.indicator],
        description: connection.message ?? undefined,
        color: look.value?.color ?? 'neutral'
    })
}
</script>

<template>
    <UButton
        v-if="look"
        :icon="look.icon"
        :color="look.color"
        variant="soft"
        class="p-2.5"
        :title="strings.status[connection.indicator]"
        :ui="{leadingIcon: look.spin ? 'animate-spin' : ''}"
        data-testid="status"
        :data-state="connection.indicator"
        @click="explain"
    />
</template>
