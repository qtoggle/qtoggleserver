<script setup lang="ts">
import {computed, ref} from 'vue'

import type {DashboardWidget} from '@/api/types'
import WidgetFrame from '@/components/dashboard/WidgetFrame.vue'
import {resolveColor} from '@/dashboard/colors'

import {cfgString} from './config'
import {sequenceConfig} from './sequence'
import {portUsable, useWidget} from './use-widget'

const props = defineProps<{widget: DashboardWidget}>()

const config = computed(() => props.widget.config)
const portId = computed(() => cfgString(config.value, 'portId'))
const sequence = computed(() => sequenceConfig(config.value))
const color = computed(() => resolveColor(config.value?.color))

const w = useWidget(() => props.widget, {
    isValid: () => !!sequence.value && portUsable(w.port(portId.value), {writable: true}),
    ports: () => [portId.value]
})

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
        <div class="flex size-full items-center justify-center">
            <button
                type="button"
                class="aspect-square touch-none rounded-full transition-[background-color,transform] select-none"
                :class="pressed ? 'scale-95' : ''"
                :style="{
                    width: '70cqmin',
                    border: `3cqmin solid ${color}`,
                    backgroundColor: pressed ? color : 'transparent'
                }"
                data-testid="sequence-button"
                @pointerdown="press"
                @pointerup="pressed = false"
                @pointercancel="pressed = false"
                @lostpointercapture="pressed = false"
            />
        </div>
    </WidgetFrame>
</template>
