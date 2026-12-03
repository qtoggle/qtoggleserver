<script setup lang="ts">
import {computed} from 'vue'

import type {DeviceStatus} from '@/ports/devices'
import type {PortStatus} from '@/ports/ports'
import {strings} from '@/strings'

const props = defineProps<{status: DeviceStatus | PortStatus}>()

const colors: Record<string, string> = {
    'main': 'bg-primary',
    'online': 'bg-(--qt-green)',
    'permanently-offline': 'bg-(--qt-orange)',
    'offline': 'bg-(--qt-gray)',
    'disabled': 'bg-(--qt-lightgray)'
}
const color = computed(() => colors[props.status] ?? 'bg-(--qt-gray)')
</script>

<template>
    <span
        class="inline-block size-2.5 shrink-0 rounded-full"
        :class="color"
        :title="strings.ports.statuses[status]"
        :data-status="status"
    />
</template>
