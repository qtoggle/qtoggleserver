<script setup lang="ts">
import {computed, onUnmounted, ref} from 'vue'

import type {DashboardWidget} from '@/api/types'
import WidgetFrame from '@/components/dashboard/WidgetFrame.vue'
import {resolveColor} from '@/dashboard/colors'

import {cfgNumber, cfgString} from './config'
import {pushButtonValue} from './logic'
import {portUsable, useWidget} from './use-widget'

const props = defineProps<{widget: DashboardWidget}>()

const config = computed(() => props.widget.config)
const portId = computed(() => cfgString(config.value, 'portId'))
const color = computed(() => resolveColor(config.value?.color))

const w = useWidget(() => props.widget, {
    isValid: () => portUsable(w.port(portId.value), {writable: true}),
    ports: () => [portId.value]
})
const port = computed(() => w.port(portId.value))

const pressed = ref(false)
let releaseTimer: ReturnType<typeof setTimeout> | null = null

function press(event: PointerEvent): void {
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
    pressed.value = true
    w.vibrate()
    void w.write(portId.value, pushButtonValue(port.value, config.value, true))

    // Released on its own after `timeout` milliseconds; 0 waits for the user, as in the old UI.
    const timeout = cfgNumber(config.value, 'timeout', 1000)
    if (timeout > 0) {
        releaseTimer = setTimeout(release, timeout)
    }
}

function release(): void {
    if (releaseTimer != null) {
        clearTimeout(releaseTimer)
        releaseTimer = null
    }
    if (!pressed.value) {
        return
    }
    pressed.value = false
    w.vibrate()
    void w.write(portId.value, pushButtonValue(port.value, config.value, false))
}

onUnmounted(release)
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
                data-testid="push-button"
                :data-pressed="pressed"
                @pointerdown="press"
                @pointerup="release"
                @pointercancel="release"
                @lostpointercapture="release"
            />
        </div>
    </WidgetFrame>
</template>
