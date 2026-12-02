<script setup lang="ts">
import {computed} from 'vue'

import {LABEL_FONT_SIZE, LABEL_HEIGHT} from '@/dashboard/layout'
import type {WidgetState} from '@/dashboard/widgets/use-widget'

const props = defineProps<{
    label?: string
    state: WidgetState
    errorMessage?: string | null
    interactive: boolean
    hasFrame?: boolean
}>()

// Its em is its own font size, so the cell-based height is divided by it.
const labelStyle = {
    fontSize: `${LABEL_FONT_SIZE}em`,
    height: `${LABEL_HEIGHT / LABEL_FONT_SIZE}em`,
    lineHeight: `${LABEL_HEIGHT / LABEL_FONT_SIZE}em`
}

const status = computed(() => ({
    normal: null,
    progress: {icon: 'i-lucide-refresh-cw', class: 'animate-spin text-muted'},
    error: {icon: 'i-lucide-circle-alert', class: 'text-error'},
    invalid: {icon: 'i-lucide-triangle-alert', class: 'text-warning'}
})[props.state])
</script>

<template>
    <div
        class="relative flex size-full flex-col"
        :class="hasFrame ? 'rounded-[0.05em] bg-elevated ring-1 ring-default' : ''"
        :data-state="state"
    >
        <!-- Plain text, not HTML as in the old UI. -->
        <div
            v-if="label"
            class="shrink-0 truncate text-center text-muted"
            :style="labelStyle"
            data-testid="widget-label"
        >
            {{ label }}
        </div>
        <!-- Content sizes itself with container query units, so it scales with the widget. -->
        <div class="relative min-h-0 flex-1 [container-type:size]">
            <slot />
        </div>
        <span
            v-if="status"
            class="absolute right-0 top-0 flex"
            :style="{fontSize: '0.15em'}"
            :title="errorMessage ?? undefined"
            data-testid="widget-status"
        >
            <UIcon :name="status.icon" :class="status.class" />
        </span>
        <!-- Blocks input when the widget can't be operated, as the old UI's glass. -->
        <div v-if="!interactive" class="absolute inset-0" data-testid="widget-glass" />
    </div>
</template>
