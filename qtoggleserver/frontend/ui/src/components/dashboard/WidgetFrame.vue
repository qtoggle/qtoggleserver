<script setup lang="ts">
import {computed} from 'vue'

import {LABEL_FONT_SIZE, LABEL_HEIGHT} from '@/dashboard/layout'
import {effectsDisabled} from '@/client-settings'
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

// The card's edge shows the state, so no icon has to share a corner with the edit buttons.
const STATUS_RING = {progress: 'ring-primary', error: 'ring-error', invalid: 'ring-warning'} as const

const ring = computed(() => props.state === 'normal' ? null : STATUS_RING[props.state])
const tip = computed(() => props.state === 'normal'
    ? undefined
    : props.state === 'error' && props.errorMessage
        ? props.errorMessage
        : strings.dashboard.widgetStatus[props.state])
const pulse = computed(() => props.state === 'progress' && !effectsDisabled.value)
</script>

<template>
    <!-- Every widget is a card, inset so neighbors keep a gap; framed ones (charts, video) get a stronger edge. -->
    <UTooltip :text="tip" :disabled="!tip" :content="{side: 'top'}">
        <div
            class="relative m-[0.03em] flex h-[calc(100%-0.06em)] flex-col
                rounded-[0.08em] bg-elevated/60 ring-1 dark:bg-elevated"
            :class="hasFrame ? 'ring-accented' : 'ring-default'"
            :data-state="state"
            :data-status="state"
            data-testid="widget-status"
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
                v-if="ring"
                class="pointer-events-none absolute -inset-px rounded-[0.08em] ring-2"
                :class="[ring, pulse ? 'motion-safe:animate-pulse' : '']"
                data-testid="widget-ring"
            />
            <span v-if="tip" class="sr-only" data-testid="widget-status-text">{{ tip }}</span>
            <!-- Blocks input when the widget can't be operated, as the old UI's glass. -->
            <div v-if="!interactive" class="absolute inset-0" data-testid="widget-glass" />
        </div>
    </UTooltip>
</template>
