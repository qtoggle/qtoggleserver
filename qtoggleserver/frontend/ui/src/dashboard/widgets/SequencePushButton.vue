<script setup lang="ts">
import {computed, ref} from 'vue'

import type {DashboardWidget} from '@/api/types'
import RoundButton from '@/components/dashboard/RoundButton.vue'
import WidgetFrame from '@/components/dashboard/WidgetFrame.vue'
import {DISABLED_COLOR, resolveColor} from '@/dashboard/colors'

import {cfgString} from './config'
import {sequenceConfig} from './sequence'
import {portUsable, useWidget} from './use-widget'

const props = defineProps<{widget: DashboardWidget}>()

const config = computed(() => props.widget.config)
const portId = computed(() => cfgString(config.value, 'portId'))
const sequence = computed(() => sequenceConfig(config.value))

const w = useWidget(() => props.widget, {
    isValid: () => !!sequence.value && portUsable(w.port(portId.value), {writable: true}),
    ports: () => [portId.value]
})
const color = computed(() => w.disabled.value ? DISABLED_COLOR : resolveColor(config.value?.color))

const pressed = ref(false)

// A press plays the whole sequence; release does nothing. The old UI kept PushButton's auto-release timer, which
// only vibrated a second time.
function press(event: PointerEvent): void {
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
    pressed.value = true
    w.vibrate()
    if (sequence.value) {
        const {values, delays, repeat} = sequence.value
        void w.writeSequence(portId.value, values, delays, repeat)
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
        <RoundButton
            :color="color"
            :pressed="pressed"
            data-testid="sequence-button"
            :data-pressed="pressed"
            @pointerdown="press"
            @pointerup="pressed = false"
            @pointercancel="pressed = false"
            @lostpointercapture="pressed = false"
        />
    </WidgetFrame>
</template>
