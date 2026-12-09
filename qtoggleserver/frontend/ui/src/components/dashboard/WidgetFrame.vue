<script setup lang="ts">
import {computed, ref} from 'vue'

import {LABEL_FONT_SIZE, LABEL_HEIGHT} from '@/dashboard/layout'
import {strings} from '@/strings'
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

// The old UI faded a widget it could not use to gray. Progress shows a small spinner.
const faded = computed(() => props.state === 'invalid' || props.state === 'error')
const tip = computed(() => props.state === 'normal'
    ? undefined
    : props.state === 'error' && props.errorMessage
        ? props.errorMessage
        : strings.dashboard.widgetStatus[props.state])

// The tooltip mounts only while hovered: one per widget costs several components, and most never show.
const frame = ref<HTMLElement | null>(null)
const hovered = ref(false)
</script>

<template>
    <!-- Only framed widgets (charts, video) are cards, as in the old UI; the others sit straight on the panel. -->
    <div
        ref="frame"
        class="relative m-[0.03em] flex h-[calc(100%-0.06em)] flex-col rounded-[0.08em] transition-[opacity,filter]"
        :class="[hasFrame ? 'bg-elevated/60 ring-1 ring-accented dark:bg-elevated' : '',
                 faded ? 'opacity-50 grayscale' : '']"
        :data-state="state"
        :data-status="state"
        data-testid="widget-status"
        @pointerenter="hovered = true"
        @pointerleave="hovered = false"
    >
        <!-- Plain text, not HTML as in the old UI. -->
        <div
            v-if="label"
            class="shrink-0 truncate px-[0.06em] text-center font-medium text-toned"
            :class="hasFrame ? 'border-b border-default' : ''"
            :style="labelStyle"
            data-testid="widget-label"
        >
            {{ label }}
        </div>
        <!-- Content sizes itself with container query units, so it scales with the widget. -->
        <div class="relative min-h-0 flex-1 [container-type:size]">
            <slot />
        </div>
        <UIcon
            v-if="state === 'progress'"
            name="i-bi-arrow-repeat"
            class="pointer-events-none absolute top-1 left-1 size-4 animate-spin text-muted"
            data-testid="widget-spinner"
        />
        <span v-if="tip" class="sr-only" data-testid="widget-status-text">{{ tip }}</span>
        <!-- Blocks input when the widget can't be operated, as the old UI's glass. -->
        <div v-if="!interactive" class="absolute inset-0" data-testid="widget-glass" />
        <UTooltip
            v-if="tip && hovered"
            :text="tip"
            :reference="frame ?? undefined"
            :open="true"
            :content="{side: 'top'}"
        />
    </div>
</template>
