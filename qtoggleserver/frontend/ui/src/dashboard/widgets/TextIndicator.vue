<script setup lang="ts">
import {computed} from 'vue'

import type {DashboardWidget} from '@/api/types'
import WidgetFrame from '@/components/dashboard/WidgetFrame.vue'
import {resolveColor} from '@/dashboard/colors'

import {cfgNumber, cfgString} from './config'
import {textIndicatorDisplay} from './logic'
import {portUsable, useWidget} from './use-widget'

const props = defineProps<{widget: DashboardWidget}>()

const config = computed(() => props.widget.config)
const portId = computed(() => cfgString(config.value, 'portId'))

const w = useWidget(() => props.widget, {isValid: () => portUsable(w.port(portId.value)), ports: () => [portId.value]})
const port = computed(() => w.port(portId.value))

const shown = computed(() => {
    const display = textIndicatorDisplay(port.value, config.value)
    // A port without a value (such as a disabled one) still shows a placeholder, washed out with the widget.
    return display.text ? display : {...display, text: '–'}
})
// Taller than the font, so `truncate`'s overflow doesn't cut off letters that reach below the line, such as g and y.
const LINE_HEIGHT = 1.2
/**
 * Fit one line of text: the configured size, but no wider or taller than the widget. About 0.55em is a character's
 * width.
 */
const fontSize = computed(() => {
    const size = cfgNumber(config.value, 'size', 5) * 10
    return `min(${size}%, ${150 / shown.value.text.length}cqw, ${100 / LINE_HEIGHT}cqh)`
})
</script>

<template>
    <WidgetFrame
        :label="widget.label"
        :state="w.state.value"
        :error-message="w.errorMessage.value"
        :interactive="w.interactive.value"
    >
        <div class="flex size-full items-center justify-center overflow-hidden">
            <!-- `size` is in tenths of a cell, as in the old UI. Plain text, not HTML. -->
            <span
                class="truncate transition-colors"
                :style="{fontSize, lineHeight: LINE_HEIGHT, color: resolveColor(shown.color)}"
                data-testid="text"
            >{{ shown.text }}</span>
        </div>
    </WidgetFrame>
</template>
