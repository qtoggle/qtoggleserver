<script setup lang="ts">
import {computed, shallowRef, useTemplateRef} from 'vue'

import type {DashboardWidget} from '@/api/types'
import {bezelPx, useCellSize} from '@/components/dashboard/round'
import WidgetFrame from '@/components/dashboard/WidgetFrame.vue'
import {cssColor} from '@/dashboard/chart-colors'
import {DISABLED_COLOR, resolveColor} from '@/dashboard/colors'
import {CELL_PADDING} from '@/dashboard/layout'
import {contrastRatio, cssColorChannels, themeChanges} from '@/utils/theme-color'

import type {Tick} from './analog'
import {
    analogConfig, analogText, analogTicks, clampValue, colorAt, factorToValue, roundForWrite, snapFactor, valueToFactor
} from './analog'
import {portUsable, useOptimistic, useWidget} from './use-widget'

const props = defineProps<{
    widget: DashboardWidget
    /** ProgressBar: a fill instead of a handle, and no input. */
    readonly?: boolean
    /** MultiValueSlider: only the custom ticks, evenly spaced, on a plain track. */
    ticksOnly?: boolean
}>()

/** Fractions of the track's thickness, as in the old UI. */
const TEXT_FACTOR = 0.2
const TICKS_FACTOR_HORIZONTAL = 0.2
const TICKS_FACTOR_VERTICAL = 0.3
/** Loose snapping pulls the handle in within this many cells of a tick. */
const LOOSE_SNAP_CELLS = 0.1
/** Moves after a release or a change from elsewhere ease in; a drag follows the pointer at once. */
const MOVE_TRANSITION = 'transition-[left,bottom,width,height,background-color]'
/** Below this contrast with the fill, text over it takes the page background color, as in the old UI. */
const MIN_TEXT_CONTRAST = 1.5

const config = computed(() => analogConfig(props.widget.config, props.ticksOnly))
const ticks = computed(() => analogTicks(config.value, props.ticksOnly))

const w = useWidget(() => props.widget, {
    isValid: () => portUsable(w.port(config.value.portId), {writable: !props.readonly, type: 'number'}),
    ports: () => [config.value.portId]
})
const port = computed(() => w.port(config.value.portId))

// Geometry in pixels, from the content box; one cell is the grid's font size.
const content = useTemplateRef<HTMLElement>('content')
const {width, height, cell} = useCellSize(content)
const vertical = computed(() => width.value <= height.value)
const length = computed(() => vertical.value ? height.value : width.value)

const ticksFactor = computed(() => {
    if (!config.value.displayTicks) {
        return 0
    }
    if (!vertical.value) {
        return TICKS_FACTOR_HORIZONTAL
    }

    // Longer labels need more room beside a vertical track. The old UI measured `min` twice; this uses both ends.
    const unit = config.value.displayTicksUnits ? config.value.unit : ''
    const labels = [config.value.min, config.value.max].map(v => v.toFixed(config.value.decimals) + unit)
    const longest = Math.max(...labels.map(label => label.length))
    return TICKS_FACTOR_VERTICAL * (1 + 1.5 * (longest - 2) / 10)
})
const fullThickness = computed(() => vertical.value ? width.value : height.value)
const thickness = computed(() => fullThickness.value * (1 - ticksFactor.value))
const padding = computed(() => CELL_PADDING * cell.value)
const bezel = computed(() => props.ticksOnly ? 0 : bezelPx(cell.value))
// The handle keeps its track-colored ring even without a bezel, as in the old UI, so it never touches the edge.
const ring = computed(() => bezelPx(cell.value))
// Whole pixels, so the bezel is even on all sides.
const trackThickness = computed(() => Math.round(thickness.value - 2 * padding.value))
const handleSize = computed(() => trackThickness.value - 4 * bezel.value)
/** How far the handle or fill can travel, in pixels. */
const usefulLength = computed(() => props.readonly
    ? length.value - 4 * bezel.value - 2 * padding.value
    : length.value - thickness.value)

interface Drag {
    startFactor: number
    startPos: number
    factor: number
    dragFactor: number
    tick: Tick | null
    moved: boolean
}

// Shallow, so its tick stays the object `snapFactor` returns. A reactive copy never matches, and vibrates on each move.
const drag = shallowRef<Drag | null>(null)

const portValue = computed(() => {
    const value = port.value?.value
    return typeof value === 'number' ? value : null
})

// The released value stays on until the server agrees, so the handle does not bounce back to the old value.
const settled = useOptimistic(() => portValue.value)

/** The shown value: the one being dragged, or the port's. */
const shown = computed(() => {
    if (drag.value) {
        const value = drag.value.tick?.value ?? factorToValue(config.value, drag.value.factor)
        return {value, factor: drag.value.dragFactor, tick: drag.value.tick, progress: false}
    }

    let value = settled.shown.value
    if (value == null) {
        return null
    }

    // Negative values show as positive with a busy ring, as the old `negativeProgress`.
    const progress = config.value.negativeProgress && value < 0
    value = clampValue(config.value, progress ? -value : value)
    const tick = ticks.value.find(t => t.value === value) ?? null
    return {value, factor: tick?.factor ?? valueToFactor(config.value, value), tick, progress}
})

const valueColor = computed(() => {
    // The old UI used the disabled color when there was no value; a slider that can't be used gets it too.
    if (!shown.value || (w.disabled.value && !props.readonly)) {
        return DISABLED_COLOR
    }
    // Stored tick colors are old names, such as `@yellow-color`.
    const tickColor = props.ticksOnly ? shown.value.tick?.color : undefined
    if (tickColor) {
        return resolveColor(tickColor)
    }
    return colorAt(config.value, shown.value.value)
})
const position = computed(() => (shown.value?.factor ?? 0) * usefulLength.value)

const theme = themeChanges()
const textColor = computed(() => {
    void theme.value
    if (!shown.value || shown.value.factor <= 0.5 || props.ticksOnly) {
        return 'var(--ui-text)'
    }
    const text = cssColorChannels(cssColor('var(--ui-text)'))
    const fill = cssColorChannels(cssColor(valueColor.value))
    return text && fill && contrastRatio(text, fill) < MIN_TEXT_CONTRAST ? 'var(--ui-bg)' : 'var(--ui-text)'
})
const text = computed(() => shown.value ? analogText(config.value, shown.value.value, shown.value.tick) : '')

const trackStyle = computed(() => ({
    width: vertical.value ? `${trackThickness.value}px` : '100%',
    height: vertical.value ? '100%' : `${trackThickness.value}px`,
    margin: vertical.value ? '0 auto' : undefined,
    border: `${bezel.value}px solid var(--round-track)`,
    background: props.ticksOnly ? 'var(--round-track)' : trackBackground.value
}))

/** As in the old UI, the whole track is colored; the cover hides the part past the handle, leaving a thin outline. */
const trackBackground = computed(() => {
    if (!shown.value || (w.disabled.value && !props.readonly)) {
        return DISABLED_COLOR
    }
    const [start, end] = [resolveColor(config.value.minColor), resolveColor(config.value.maxColor)]
    return `linear-gradient(to ${vertical.value ? 'top' : 'right'}, ${start}, ${end})`
})

/** Hides the track's color one bezel in, leaving a thin outline. A slider's cover wraps the handle. */
const coverStyle = computed(() => {
    const edge = `${bezel.value}px`
    // A progress bar's cover stays whole, so the outline stays round at both ends; its fill goes on top.
    const start = props.readonly ? edge : `${position.value + bezel.value}px`
    return vertical.value
        ? {left: edge, right: edge, top: edge, bottom: start}
        : {top: edge, bottom: edge, left: start, right: edge}
})

/** A progress bar's fill, from the min color to the value's, as the old UI's cursor. The track clips its ends. */
const fillStyle = computed(() => {
    const direction = vertical.value ? 'top' : 'right'
    const background = shown.value
        ? `linear-gradient(to ${direction}, ${resolveColor(config.value.minColor)}, ${valueColor.value})`
        : DISABLED_COLOR
    const [edge, size] = [`${bezel.value}px`, `${position.value}px`]
    return vertical.value
        ? {background, left: 0, right: 0, bottom: edge, height: size}
        : {background, top: 0, bottom: 0, left: edge, width: size}
})

const ticksStyle = computed(() => {
    const room = `${fullThickness.value * ticksFactor.value}px`
    const margin = `${thickness.value / 2}px`
    return vertical.value
        ? {width: room, marginTop: margin, marginBottom: margin}
        : {height: room, marginLeft: margin, marginRight: margin}
})

function tickStyle(tick: Tick): Record<string, string | undefined> {
    const color = config.value.colorTicks
        ? (tick.color ? resolveColor(tick.color) : colorAt(config.value, tick.value))
        : undefined
    const fontSize = `${TEXT_FACTOR * thickness.value}px`
    return vertical.value
        ? {fontSize, color, bottom: `${tick.factor * 100}%`, right: '0.2em', transform: 'translateY(50%)'}
        : {fontSize, color, left: `${tick.factor * 100}%`, top: '0.2em', transform: 'translateX(-50%)'}
}

const handleStyle = computed(() => ({
    width: `${handleSize.value}px`,
    height: `${handleSize.value}px`,
    margin: `${bezel.value}px`,
    background: shown.value?.progress ? 'transparent' : valueColor.value,
    border: `${ring.value}px solid var(--round-track)`,
    ...(vertical.value ? {bottom: `${position.value}px`, left: 0} : {left: `${position.value}px`, top: 0})
}))

/** The value sits in the larger free part of the track. */
const textStyle = computed(() => {
    const pos = position.value
    const before = (shown.value?.factor ?? 0) > 0.5
    const fontSize = `${TEXT_FACTOR * thickness.value}px`
    // A progress bar's fill ends where its cover starts; a slider's free part starts past the handle and its margins.
    const fill = pos + (props.readonly ? bezel.value : 0)
    const start = `${pos + bezel.value + (props.readonly ? 0 : handleSize.value + bezel.value)}px`
    const end = `${props.readonly ? bezel.value : 0}px`
    if (vertical.value) {
        return before
            ? {fontSize, bottom: 0, height: `${fill}px`, left: 0, right: 0}
            : {fontSize, top: end, bottom: start, left: 0, right: 0}
    }
    return before
        ? {fontSize, left: 0, width: `${fill}px`, top: 0, bottom: 0}
        : {fontSize, right: end, left: start, top: 0, bottom: 0}
})

function axis(event: PointerEvent): number {
    return vertical.value ? -event.clientY : event.clientX
}

function onPointerDown(event: PointerEvent): void {
    if (props.readonly) {
        return
    }
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
    const startFactor = shown.value?.factor ?? 0
    drag.value = {
        startFactor, startPos: axis(event), factor: startFactor, dragFactor: startFactor, tick: null, moved: false
    }
}

function onPointerMove(event: PointerEvent): void {
    if (!drag.value || usefulLength.value <= 0) {
        return
    }
    const delta = axis(event) - drag.value.startPos
    const raw = Math.min(1, Math.max(0, drag.value.startFactor + delta / usefulLength.value))
    const looseDistance = LOOSE_SNAP_CELLS * cell.value / usefulLength.value
    const snapped = snapFactor(ticks.value, config.value.snap, raw, looseDistance)
    if (snapped.tick && snapped.tick !== drag.value.tick) {
        w.vibrate()
    }
    drag.value = {
        ...drag.value, factor: snapped.factor, dragFactor: snapped.dragFactor, tick: snapped.tick,
        moved: drag.value.moved || delta !== 0
    }
}

async function onPointerUp(): Promise<void> {
    const ended = drag.value
    drag.value = null
    // A press that doesn't move sets nothing, as before.
    if (!ended?.moved) {
        return
    }

    const raw = ended.tick?.value ?? factorToValue(config.value, ended.factor)
    const value = roundForWrite(config.value, port.value, raw)
    // Compared with what is shown, so dragging back during a pending write still writes.
    if (value !== settled.shown.value) {
        if (value === portValue.value) {
            settled.clear()
        }
        else {
            settled.set(value)
        }
        if (!await w.write(config.value.portId, value)) {
            settled.clear()
        }
    }
}
</script>

<template>
    <WidgetFrame
        :label="widget.label"
        :state="w.state.value"
        :error-message="w.errorMessage.value"
        :interactive="w.interactive.value || readonly"
    >
        <div
            ref="content"
            class="relative flex size-full"
            :class="vertical ? 'flex-row' : 'flex-col'"
        >
            <div
                v-if="config.displayTicks"
                class="relative shrink-0 text-muted"
                :style="ticksStyle"
                data-testid="ticks"
            >
                <template v-for="(tick, i) in ticks" :key="i">
                    <span
                        v-if="i % config.ticksStep === 0"
                        class="absolute whitespace-nowrap leading-none"
                        :style="tickStyle(tick)"
                    >{{ tick.label }}</span>
                </template>
            </div>
            <div class="relative flex-1" :style="{padding: `${padding}px`}">
                <div
                    class="round-track relative overflow-hidden"
                    :class="readonly ? '' : 'cursor-pointer touch-none select-none'"
                    :style="trackStyle"
                    data-testid="analog-track"
                    @pointerdown="onPointerDown"
                    @pointermove="onPointerMove"
                    @pointerup="onPointerUp"
                    @pointercancel="drag = null"
                >
                    <div
                        v-if="!ticksOnly"
                        class="absolute rounded-full bg-(--round-track)"
                        :class="drag ? '' : MOVE_TRANSITION"
                        :style="coverStyle"
                        data-testid="analog-cover"
                    />
                    <div
                        v-if="readonly"
                        class="absolute"
                        :class="MOVE_TRANSITION"
                        :style="fillStyle"
                        data-testid="analog-fill"
                    />
                    <div
                        v-if="!readonly"
                        class="absolute flex items-center justify-center rounded-full"
                        :class="drag ? '' : MOVE_TRANSITION"
                        :style="handleStyle"
                        data-testid="analog-handle"
                    >
                        <!-- The old UI's progress disk: a faint ring and a spinning quarter arc. -->
                        <svg
                            v-if="shown?.progress"
                            class="size-full animate-spin"
                            viewBox="0 0 100 100"
                            fill="none"
                            stroke-width="12.5"
                            :stroke="valueColor"
                            data-testid="analog-progress"
                        >
                            <circle
                                cx="50"
                                cy="50"
                                r="43.75"
                                stroke-opacity="0.2"
                            />
                            <path d="M 50 6.25 A 43.75 43.75 0 0 1 93.75 50" />
                        </svg>
                    </div>
                    <div
                        v-if="config.displayValue && shown"
                        class="pointer-events-none absolute flex items-center justify-center font-medium leading-none"
                        :style="{...textStyle, color: textColor}"
                        data-testid="analog-text"
                    >
                        {{ text }}
                    </div>
                </div>
            </div>
        </div>
    </WidgetFrame>
</template>
