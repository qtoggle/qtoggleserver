<script setup lang="ts">
import {computed} from 'vue'

import type {DashboardWidget} from '@/api/types'
import WidgetFrame from '@/components/dashboard/WidgetFrame.vue'
import {resolveColor} from '@/dashboard/colors'

import {cfgString} from './config'
import {onOffIndicatorState} from './logic'
import {portUsable, useWidget} from './use-widget'

const props = defineProps<{widget: DashboardWidget}>()

const config = computed(() => props.widget.config)
const portId = computed(() => cfgString(config.value, 'portId'))

const w = useWidget(() => props.widget, {isValid: () => portUsable(w.port(portId.value)), ports: () => [portId.value]})
const port = computed(() => w.port(portId.value))

const on = computed(() => onOffIndicatorState(port.value, config.value))

const fill = computed(() => {
    if (on.value === null) {
        return 'var(--ui-bg-accented)'
    }

    return on.value ? resolveColor(config.value?.color) : resolveColor('@gray-color')
})
</script>

<template>
    <WidgetFrame
        :label="widget.label"
        :state="w.state.value"
        :error-message="w.errorMessage.value"
        :interactive="w.interactive.value"
    >
        <div class="flex size-full items-center justify-center">
            <div
                class="aspect-square rounded-full transition-colors"
                :style="{width: '70cqmin', backgroundColor: fill, boxShadow: on ? `0 0 8cqmin ${fill}` : undefined}"
                data-testid="led"
                :data-on="on"
            />
        </div>
    </WidgetFrame>
</template>
