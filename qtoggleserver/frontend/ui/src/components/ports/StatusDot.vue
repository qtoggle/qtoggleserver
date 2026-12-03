<script setup lang="ts">
import {computed} from 'vue'

import type {DeviceStatus} from '@/ports/devices'
import type {PortStatus} from '@/ports/ports'
import {strings} from '@/strings'

const props = defineProps<{status: DeviceStatus | PortStatus}>()

const colors: Record<string, string> = {
    'main': 'bg-primary',
    'online': 'bg-green-500',
    'permanently-offline': 'bg-orange-500',
    'offline': 'bg-neutral-400 dark:bg-neutral-600'
}
const color = computed(() => colors[props.status])
</script>

<template>
    <span
        class="inline-block size-2.5 shrink-0 rounded-full"
        :class="color ?? 'border border-dashed border-muted'"
        :title="strings.ports.statuses[status]"
        :data-status="status"
    />
</template>
