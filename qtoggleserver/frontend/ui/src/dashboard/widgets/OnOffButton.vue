<script setup lang="ts">
import {computed, ref, useTemplateRef} from 'vue'

import type {DashboardWidget} from '@/api/types'
import {bezelPx, useCellSize} from '@/components/dashboard/round'
import WidgetFrame from '@/components/dashboard/WidgetFrame.vue'
import {DISABLED_COLOR, resolveColor} from '@/dashboard/colors'
import {CELL_PADDING} from '@/dashboard/layout'

import {cfgString} from './config'
import {onOffButtonState, onOffButtonValue} from './logic'
import {portUsable, useOptimistic, useWidget} from './use-widget'

const props = defineProps<{widget: DashboardWidget}>()

const config = computed(() => props.widget.config)
const portId = computed(() => cfgString(config.value, 'portId'))

const w = useWidget(() => props.widget, {
    isValid: () => portUsable(w.port(portId.value), {writable: true}),
    ports: () => [portId.value]
})
const color = computed(() => w.disabled.value ? DISABLED_COLOR : resolveColor(config.value?.color))
const port = computed(() => w.port(portId.value))

const actualOn = computed(() => onOffButtonState(port.value, config.value))
const on = useOptimistic(() => actualOn.value)

async function switchTo(target: boolean): Promise<void> {
    on.set(target)
    if (!await w.write(portId.value, onOffButtonValue(port.value, config.value, target))) {
        on.clear()
    }
}

// Geometry: a pill along the longer side, 2:1 when there is room, with the cell padding free around it.
const content = useTemplateRef<HTMLElement>('content')
const {width, height, cell} = useCellSize(content)
const horizontal = computed(() => width.value >= height.value)
const length = computed(() => Math.min(Math.max(width.value, height.value), 2 * Math.min(width.value, height.value)))
const thickness = computed(() => length.value / 2)
const padding = computed(() => CELL_PADDING * cell.value)
// Whole pixels, so the bezel is even on all sides.
const trackThickness = computed(() => Math.round(thickness.value - 2 * padding.value))
const trackLength = computed(() => Math.round(length.value - 2 * padding.value))
const travel = computed(() => trackLength.value - trackThickness.value)
const bezel = computed(() => bezelPx(cell.value))

// Dragging: past halfway switches, as in the old UI; a near-still press is a tap.
/** `moved` is the pointer's own travel, unclamped: a tap is a press that barely moves, in any direction. */
const drag = ref<{start: number, offset: number, moved: number, passed: boolean} | null>(null)

function axisPosition(event: PointerEvent): number {
    return horizontal.value ? event.clientX : -event.clientY
}

function onPointerDown(event: PointerEvent): void {
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
    drag.value = {start: axisPosition(event), offset: 0, moved: 0, passed: false}
}

function onPointerMove(event: PointerEvent): void {
    if (!drag.value) {
        return
    }
    const direction = on.shown.value ? -1 : 1
    const delta = axisPosition(event) - drag.value.start
    const offset = Math.max(0, Math.min(travel.value, delta * direction))
    const passed = offset > travel.value / 2
    if (passed !== drag.value.passed) {
        w.vibrate()
    }
    drag.value = {...drag.value, offset, moved: Math.max(drag.value.moved, Math.abs(delta)), passed}
}

function onPointerUp(): void {
    const ended = drag.value
    drag.value = null
    if (!ended) {
        return
    }
    if (ended.moved < thickness.value * 0.05 || ended.passed) {
        void switchTo(!on.shown.value)
    }
}

const handlePosition = computed(() => {
    const base = on.shown.value ? travel.value : 0
    const offset = drag.value?.offset ?? 0
    return on.shown.value ? base - offset : base + offset
})
</script>

<template>
    <WidgetFrame
        :label="widget.label"
        :state="w.state.value"
        :error-message="w.errorMessage.value"
        :interactive="w.interactive.value"
    >
        <div ref="content" class="flex size-full items-center justify-center">
            <div
                class="round-track relative cursor-pointer touch-none overflow-hidden select-none"
                :style="{
                    width: `${horizontal ? trackLength : trackThickness}px`,
                    height: `${horizontal ? trackThickness : trackLength}px`
                }"
                data-testid="onoff-track"
                :data-on="on.shown.value"
                @pointerdown="onPointerDown"
                @pointermove="onPointerMove"
                @pointerup="onPointerUp"
                @pointercancel="drag = null"
            >
                <!-- The ON and OFF texts ride with the handle, one pill step away, so the free part shows its word. -->
                <div
                    class="absolute"
                    :class="drag ? '' : 'transition-transform'"
                    :style="{
                        width: `${trackThickness}px`,
                        height: `${trackThickness}px`,
                        padding: `${bezel}px`,
                        left: 0,
                        top: horizontal ? 0 : undefined,
                        bottom: horizontal ? undefined : 0,
                        fontSize: `${thickness * 0.3}px`,
                        transform: horizontal ? `translateX(${handlePosition}px)` : `translateY(${-handlePosition}px)`
                    }"
                >
                    <div
                        class="round-handle size-full transition-colors"
                        :style="{backgroundColor: on.shown.value ? color : undefined}"
                    />
                    <span
                        class="pointer-events-none absolute inset-0 flex items-center justify-center leading-none"
                        :style="{transform: horizontal ? `translateX(${-travel}px)` : `translateY(${travel}px)`}"
                    >ON</span>
                    <span
                        class="pointer-events-none absolute inset-0 flex items-center justify-center leading-none"
                        :style="{color, transform: horizontal ? `translateX(${travel}px)` : `translateY(${-travel}px)`}"
                    >OFF</span>
                </div>
            </div>
        </div>
    </WidgetFrame>
</template>
