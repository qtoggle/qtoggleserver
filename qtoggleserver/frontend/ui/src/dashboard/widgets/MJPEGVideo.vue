<script setup lang="ts">
import {computed, onBeforeUnmount, ref, watch} from 'vue'

import type {DashboardWidget} from '@/api/types'
import WidgetFrame from '@/components/dashboard/WidgetFrame.vue'
import {resolveColor} from '@/dashboard/colors'

import {mjpegVideoConfig, mjpegVideoFit, mjpegVideoValid} from './mjpeg-video'
import {useWidget} from './use-widget'

const props = defineProps<{widget: DashboardWidget}>()

const config = computed(() => mjpegVideoConfig(props.widget.config))
const failed = ref(false)
const img = ref<HTMLImageElement | null>(null)

// A new URL deserves a new try.
watch(() => config.value.url, () => {
    failed.value = false
})

// A detached img can keep its stream open, so cut it before removal.
onBeforeUnmount(() => {
    img.value?.removeAttribute('src')
})

const w = useWidget(() => props.widget, {isValid: () => mjpegVideoValid(config.value.url, failed.value)})
</script>

<template>
    <WidgetFrame
        :label="widget.label"
        :state="w.state.value"
        :error-message="w.errorMessage.value"
        :interactive="w.interactive.value"
        has-frame
    >
        <div
            class="absolute inset-[0.025em] overflow-hidden"
            :style="{background: resolveColor(config.backgroundColor)}"
        >
            <!-- A failed stream shows the widget's invalid look, not a broken image icon. -->
            <img
                v-if="config.url && !failed"
                ref="img"
                :src="config.url"
                class="size-full"
                :style="{objectFit: mjpegVideoFit(config.preserveAspectRatio)}"
                alt=""
                data-testid="video"
                @error="failed = true"
            >
        </div>
    </WidgetFrame>
</template>
