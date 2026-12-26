<script setup lang="ts">
import {computed} from 'vue'

import type {DriverStatus} from '@/drivers/rows'
import type {DeviceStatus} from '@/ports/devices'
import type {PortStatus} from '@/ports/ports'
import {strings} from '@/strings'

const props = defineProps<{
    status: DeviceStatus | DriverStatus | PortStatus
    /** Shown on hover, instead of the usual name of the status. */
    title?: string
}>()

const colors: Record<string, string> = {
    'main': 'bg-primary',
    'online': 'bg-(--qt-green)',
    'unavailable': 'bg-(--qt-red)',
    'permanently-offline': 'bg-(--qt-orange)',
    // Disabled is the brighter gray in dark and the darker one in light. Offline takes the other.
    'offline': 'bg-(--qt-lightgray) dark:bg-(--qt-gray)',
    'disabled': 'bg-(--qt-gray) dark:bg-(--qt-lightgray)'
}
const color = computed(() => colors[props.status] ?? colors.offline)
</script>

<template>
    <span
        class="inline-block size-2.5 shrink-0 rounded-full"
        :class="color"
        :title="title ?? strings.ports.statuses[status]"
        :data-status="status"
    />
</template>
