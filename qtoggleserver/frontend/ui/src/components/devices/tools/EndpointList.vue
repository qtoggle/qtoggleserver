<script setup lang="ts">
import type {BackupEndpoint} from '@/devices/tools/backup'
import {endpointName} from '@/devices/tools/backup'
import type {StepState} from '@/devices/tools/run'

defineProps<{
    endpoints: BackupEndpoint[]
    states: Record<string, StepState>
    disabled: boolean
}>()
const selected = defineModel<Record<string, boolean>>({required: true})
</script>

<template>
    <ul class="flex flex-col gap-3" data-testid="endpoint-list">
        <li
            v-for="e in endpoints"
            :key="e.path"
            :data-testid="`endpoint-${endpointName(e.path)}`"
            :data-status="states[endpointName(e.path)]?.status ?? 'pending'"
        >
            <div class="flex items-center gap-2">
                <UCheckbox
                    v-model="selected[endpointName(e.path)]"
                    :label="e.displayName"
                    :disabled="disabled"
                    class="flex-1"
                />
                <UIcon
                    v-if="states[endpointName(e.path)]?.status === 'running'"
                    name="i-lucide-loader-circle"
                    class="size-5 animate-spin text-primary"
                />
                <UIcon
                    v-else-if="states[endpointName(e.path)]?.status === 'done'"
                    name="i-lucide-circle-check"
                    class="size-5 text-success"
                />
                <UIcon
                    v-else-if="states[endpointName(e.path)]?.status === 'failed'"
                    name="i-lucide-circle-x"
                    class="size-5 text-error"
                />
                <UIcon
                    v-else-if="states[endpointName(e.path)]?.status === 'skipped'"
                    name="i-lucide-triangle-alert"
                    class="size-5 text-warning"
                />
            </div>
            <p
                v-if="states[endpointName(e.path)]?.message"
                class="mt-1 pl-6 text-sm"
                :class="states[endpointName(e.path)]?.status === 'failed' ? 'text-error' : 'text-warning'"
            >
                {{ states[endpointName(e.path)]?.message }}
            </p>
        </li>
    </ul>
</template>
