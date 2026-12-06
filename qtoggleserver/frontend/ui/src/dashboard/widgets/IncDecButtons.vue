<script setup lang="ts">
import {useElementSize} from '@vueuse/core'
import {computed, useTemplateRef} from 'vue'

import type {DashboardWidget} from '@/api/types'
import {BEZEL_CSS, PADDING_EM} from '@/components/dashboard/round'
import WidgetFrame from '@/components/dashboard/WidgetFrame.vue'
import {DISABLED_COLOR, resolveColor} from '@/dashboard/colors'
import {strings} from '@/strings'

import {cfgString} from './config'
import {incDecNext} from './inc-dec'
import {portUsable, useWidget} from './use-widget'

const props = defineProps<{widget: DashboardWidget}>()

const config = computed(() => props.widget.config)
const portId = computed(() => cfgString(config.value, 'portId'))

const w = useWidget(() => props.widget, {
    isValid: () => portUsable(w.port(portId.value), {writable: true, type: 'number'}),
    ports: () => [portId.value]
})
const decColor = computed(() => w.disabled.value ? DISABLED_COLOR : resolveColor(config.value?.decColor))
const incColor = computed(() => w.disabled.value ? DISABLED_COLOR : resolveColor(config.value?.incColor))
const port = computed(() => w.port(portId.value))

const content = useTemplateRef<HTMLElement>('content')
const {width, height} = useElementSize(content)
const vertical = computed(() => width.value <= height.value)

function press(direction: 1 | -1): void {
    w.vibrate()
    const value = port.value?.value
    const next = incDecNext(typeof value === 'number' ? value : null, config.value, direction)
    if (next != null) {
        void w.write(portId.value, next)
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
        <div ref="content" class="size-full" :style="{padding: PADDING_EM}">
            <div
                class="round-track flex size-full overflow-hidden"
                :class="vertical ? 'flex-col-reverse' : 'flex-row'"
                :style="{gap: BEZEL_CSS, padding: BEZEL_CSS}"
                data-testid="inc-dec-bezel"
            >
                <button
                    type="button"
                    class="flex flex-1 items-center justify-center select-none
                        transition-[filter,background-color,box-shadow] active:brightness-80
                        active:[box-shadow:var(--round-pressed-shadow)]"
                    :class="vertical ? 'rounded-b-full' : 'rounded-l-full'"
                    :style="{backgroundColor: decColor}"
                    :aria-label="strings.dashboard.decrease"
                    data-testid="dec-button"
                    @click="press(-1)"
                >
                    <UIcon name="i-bi-dash" class="size-[35cqmin] [color:var(--round-track)]" />
                </button>
                <button
                    type="button"
                    class="flex flex-1 items-center justify-center select-none
                        transition-[filter,background-color,box-shadow] active:brightness-80
                        active:[box-shadow:var(--round-pressed-shadow)]"
                    :class="vertical ? 'rounded-t-full' : 'rounded-r-full'"
                    :style="{backgroundColor: incColor}"
                    :aria-label="strings.dashboard.increase"
                    data-testid="inc-button"
                    @click="press(1)"
                >
                    <UIcon name="i-bi-plus" class="size-[35cqmin] [color:var(--round-track)]" />
                </button>
            </div>
        </div>
    </WidgetFrame>
</template>
