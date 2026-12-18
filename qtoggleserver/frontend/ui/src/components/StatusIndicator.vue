<script setup lang="ts">
import {computed, onScopeDispose, ref, watch} from 'vue'

import TipButton from '@/components/TipButton.vue'
import {useConnectionStore} from '@/stores/connection'
import {strings} from '@/strings'

// Quick requests end sooner, so they don't make the icon flash.
const SYNC_DELAY_MS = 400

const connection = useConnectionStore()
const toast = useToast()

const syncShown = ref(false)
let syncTimer: ReturnType<typeof setTimeout> | undefined
watch(() => connection.busy, (busy) => {
    clearTimeout(syncTimer)
    if (busy) {
        syncTimer = setTimeout(() => syncShown.value = true, SYNC_DELAY_MS)
    }
}, {immediate: true})
// Once shown, it stays as long as the indicator's lock keeps it.
watch(() => connection.indicator, (indicator) => {
    if (indicator !== 'syncing') {
        syncShown.value = false
    }
})
onScopeDispose(() => clearTimeout(syncTimer))

const state = computed(() => connection.indicator === 'syncing' && !syncShown.value ? 'ok' : connection.indicator)

// Always in place, so nothing next to it moves when it changes. Only problems get a color.
const look = computed(() => {
    switch (state.value) {
        case 'disconnected':
            return {icon: 'i-bi-arrow-clockwise', color: 'warning' as const, iconClass: 'animate-spin'}
        case 'error':
            return {icon: 'i-bi-exclamation-circle', color: 'error' as const, iconClass: ''}
        case 'syncing':
            // Slow, so it doesn't pull the eye.
            return {
                icon: 'i-bi-arrow-repeat',
                color: 'neutral' as const,
                iconClass: 'animate-[spin_1.6s_linear_infinite] text-muted motion-reduce:animate-none'
            }
        default:
            return {icon: 'i-bi-cloud-check', color: 'neutral' as const, iconClass: 'text-dimmed'}
    }
})

// As in the old UI, clicking shows what the indicator is about.
function explain(): void {
    toast.add({
        title: strings.status[state.value],
        description: connection.message ?? undefined,
        color: look.value.color
    })
}
</script>

<template>
    <TipButton
        :tip="strings.status[state]"
        :icon="look.icon"
        :color="look.color"
        :variant="look.color === 'neutral' ? 'ghost' : 'soft'"
        class="p-2.5"
        :ui="{leadingIcon: look.iconClass}"
        data-testid="status"
        :data-state="state"
        @click="explain"
    />
</template>
