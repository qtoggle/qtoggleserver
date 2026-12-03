<script setup lang="ts">
import {strings} from '@/strings'

defineProps<{text: string}>()
defineEmits<{stop: []}>()
</script>

<template>
    <div
        class="flex items-center gap-3 rounded-md border border-default bg-elevated p-3 text-sm"
        role="status"
        data-testid="device-progress"
    >
        <UIcon name="i-lucide-loader-circle" class="size-5 shrink-0 animate-spin text-primary" />
        <span class="flex-1">{{ text }}</span>
        <UButton
            :label="strings.devices.form.stopWaiting"
            color="neutral"
            variant="ghost"
            size="xs"
            data-testid="device-stop-waiting"
            @click="$emit('stop')"
        />
    </div>
</template>
