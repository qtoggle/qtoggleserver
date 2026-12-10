<script setup lang="ts">
import {computed, onBeforeUnmount, ref, watch} from 'vue'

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
// Progress is brief and shows its spinner; a tooltip popping up on every write only gets in the way.
const tooltip = computed(() => props.state === 'progress' ? undefined : tip.value)

// The tooltip mounts only while hovered: one per widget costs several components, and most never show.
const frame = ref<HTMLElement | null>(null)
const hovered = ref(false)
const open = ref(false)
// The last text, kept while the tooltip fades out.
const shownTip = ref<string>()
watch(tooltip, (text) => {
    shownTip.value = text ?? shownTip.value
}, {immediate: true})

const OPEN_DELAY_MS = 300
// Matches the 200ms fades below; written out whole, so Tailwind finds the classes.
const FADE_MS = 200
const tooltipUi = {
    content: ['data-[state=instant-open]:animate-[fade-in_200ms_ease-out]',
        'data-[state=delayed-open]:animate-[fade-in_200ms_ease-out]',
        'data-[state=closed]:animate-[fade-out_200ms_ease-in]'].join(' ')
}
let timer: ReturnType<typeof setTimeout> | undefined

function enter(): void {
    clearTimeout(timer)
    hovered.value = true
    timer = setTimeout(() => (open.value = true), OPEN_DELAY_MS)
}

function leave(): void {
    clearTimeout(timer)
    open.value = false
    // Unmounted once faded out.
    timer = setTimeout(() => (hovered.value = false), FADE_MS)
}

onBeforeUnmount(() => clearTimeout(timer))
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
        @pointerenter="enter"
        @pointerleave="leave"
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
        <!-- Fades in after a short wait, so quick changes don't flash it. -->
        <Transition
            enter-active-class="transition-opacity duration-300 delay-200"
            leave-active-class="transition-opacity duration-300"
            enter-from-class="opacity-0"
            leave-to-class="opacity-0"
        >
            <UIcon
                v-if="state === 'progress'"
                name="i-bi-arrow-repeat"
                class="pointer-events-none absolute top-1 left-1 size-4 animate-spin text-muted"
                data-testid="widget-spinner"
            />
        </Transition>
        <span v-if="tip" class="sr-only" data-testid="widget-status-text">{{ tip }}</span>
        <!-- Blocks input when the widget can't be operated, as the old UI's glass. -->
        <div v-if="!interactive" class="absolute inset-0" data-testid="widget-glass" />
        <UTooltip
            v-if="hovered && shownTip"
            :text="shownTip"
            :reference="frame ?? undefined"
            :open="open && !!tooltip"
            :ui="tooltipUi"
            :content="{side: 'top'}"
        />
    </div>
</template>
