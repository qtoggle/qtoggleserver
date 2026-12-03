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
    progress: {icon: 'i-bi-arrow-clockwise', class: 'animate-spin text-muted'},
    error: {icon: 'i-bi-exclamation-circle', class: 'text-error'},
    invalid: {icon: 'i-bi-exclamation-triangle', class: 'text-warning'}
})[props.state])
</script>

<template>
    <!-- Every widget is a card, inset so neighbors keep a gap; framed ones (charts, video) get a stronger edge. -->
    <div
        class="relative m-[0.03em] flex h-[calc(100%-0.06em)] flex-col rounded-[0.08em] bg-elevated/60 ring-1"
        :class="hasFrame ? 'ring-accented' : 'ring-default'"
        :data-state="state"
    >
        <!-- Plain text, not HTML as in the old UI. -->
        <div
            v-if="label"
            class="shrink-0 truncate px-[0.06em] text-center font-medium text-toned"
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
            class="absolute right-[0.04em] top-[0.04em] flex"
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
