<script setup lang="ts">
import {useElementSize} from '@vueuse/core'
import {computed, ref, useTemplateRef} from 'vue'

import type {DashboardWidget} from '@/api/types'
import WidgetFrame from '@/components/dashboard/WidgetFrame.vue'
import {DISABLED_COLOR, resolveColor} from '@/dashboard/colors'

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

// Geometry: a pill along the longer side, with a round handle.
const content = useTemplateRef<HTMLElement>('content')
const {width, height} = useElementSize(content)
const horizontal = computed(() => width.value >= height.value)
const length = computed(() => {
    const longSide = Math.max(width.value, height.value)
    return Math.min(longSide, 2 * Math.min(width.value, height.value)) * 0.9
})
const thickness = computed(() => length.value / 2)
const travel = computed(() => length.value - thickness.value)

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
                class="relative cursor-pointer touch-none rounded-full bg-accented transition-colors select-none"
                :style="{
                    width: `${horizontal ? length : thickness}px`,
                    height: `${horizontal ? thickness : length}px`,
                    backgroundColor: on.shown.value ? color : undefined
                }"
                data-testid="onoff-track"
                :data-on="on.shown.value"
                @pointerdown="onPointerDown"
                @pointermove="onPointerMove"
                @pointerup="onPointerUp"
                @pointercancel="drag = null"
            >
                <div
                    class="absolute flex items-center justify-center rounded-full bg-default font-semibold shadow"
                    :class="drag ? 'transition-colors' : 'transition-[transform,color]'"
                    :style="{
                        width: `${thickness * 0.84}px`,
                        height: `${thickness * 0.84}px`,
                        left: `${thickness * 0.08}px`,
                        top: horizontal ? `${thickness * 0.08}px` : undefined,
                        bottom: horizontal ? undefined : `${thickness * 0.08}px`,
                        fontSize: `${thickness * 0.25}px`,
                        color: on.shown.value ? color : undefined,
                        transform: horizontal ? `translateX(${handlePosition}px)` : `translateY(${-handlePosition}px)`
                    }"
                >
                    {{ on.shown.value === null ? '' : on.shown.value ? 'ON' : 'OFF' }}
                </div>
            </div>
        </div>
    </WidgetFrame>
</template>
