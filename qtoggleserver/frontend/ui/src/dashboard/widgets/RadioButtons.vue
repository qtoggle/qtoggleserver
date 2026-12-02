<script setup lang="ts">
import {computed} from 'vue'

import type {DashboardWidget} from '@/api/types'
import WidgetFrame from '@/components/dashboard/WidgetFrame.vue'
import {resolveColor, tint} from '@/dashboard/colors'

import {cfgBoolean, cfgString} from './config'
import {activeRadioIndex, radioButtons, radioColors} from './radio-buttons'
import {portUsable, useOptimistic, useWidget} from './use-widget'

const props = defineProps<{widget: DashboardWidget}>()

const config = computed(() => props.widget.config)
const portId = computed(() => cfgString(config.value, 'portId'))
const vertical = computed(() => cfgBoolean(config.value, 'vertical'))
const buttons = computed(() => radioButtons(config.value))

const w = useWidget(() => props.widget, {
    isValid: () => portUsable(w.port(portId.value), {writable: true, type: 'number'}),
    ports: () => [portId.value]
})
const optimistic = useOptimistic(() => w.port(portId.value)?.value ?? null)
const activeIndex = computed(() => activeRadioIndex(buttons.value, optimistic.shown.value))

// Sizes are in cqmin of one button's cell; the old UI used a smaller label when the widget has its own.
const labelHeight = computed(() => props.widget.label ? 15 : 20)
const labelFontSize = computed(() => props.widget.label ? 10 : 13)

function buttonStyle(index: number): Record<string, string> {
    const colors = radioColors(config.value, buttons.value[index]!)
    const active = resolveColor(colors.active)

    if (index === activeIndex.value) {
        return {backgroundColor: active, border: `1.5cqmin solid ${active}`}
    }
    // The old default gray means "unset" here: idle buttons get a tint of their own color instead.
    const normal = colors.normal === '@gray-color' ? tint(active) : resolveColor(colors.normal)
    return {backgroundColor: normal, border: `1.5cqmin solid ${tint(active, 45)}`}
}

async function press(index: number): Promise<void> {
    const value = buttons.value[index]!.value
    optimistic.set(value)
    w.vibrate()
    if (!await w.write(portId.value, value)) {
        optimistic.clear()
    }
}
</script>

<template>
    <WidgetFrame
        :label="widget.label"
        :state="w.state.value"
        :error-message="w.errorMessage.value"
        :interactive="w.interactive.value"
    >
        <div class="flex size-full" :class="vertical ? 'flex-col' : 'flex-row'" data-testid="radio-buttons">
            <div
                v-for="(button, index) in buttons"
                :key="index"
                class="flex min-h-0 min-w-0 flex-1 flex-col items-center justify-end [container-type:size]"
            >
                <span
                    class="w-full shrink-0 truncate text-center text-muted"
                    :style="{
                        fontSize: `${labelFontSize}cqmin`,
                        height: `${labelHeight}cqmin`,
                        lineHeight: `${labelHeight}cqmin`
                    }"
                    data-testid="radio-label"
                >
                    {{ button.label }}
                </span>
                <div class="flex items-center justify-center" :style="{height: `${95 - labelHeight}cqmin`}">
                    <button
                        type="button"
                        class="aspect-square touch-none rounded-full transition-[background-color] select-none"
                        :style="{width: `${90 - labelHeight}cqmin`, ...buttonStyle(index)}"
                        data-testid="radio-button"
                        :data-active="index === activeIndex"
                        @pointerdown.prevent="press(index)"
                    />
                </div>
            </div>
        </div>
    </WidgetFrame>
</template>
