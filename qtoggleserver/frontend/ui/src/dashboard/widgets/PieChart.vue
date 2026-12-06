<script setup lang="ts">
import {computed} from 'vue'

import type {DashboardWidget} from '@/api/types'
import WidgetFrame from '@/components/dashboard/WidgetFrame.vue'
import {resolveColor} from '@/dashboard/colors'

import {CUTOUT, pieArcs, pieChartConfig, pieChartDisabled, pieChartValid, pieSlices, pieTotalText} from './pie-chart'
import {useWidget} from './use-widget'

const props = defineProps<{widget: DashboardWidget}>()

const config = computed(() => pieChartConfig(props.widget.config))

const w = useWidget(() => props.widget, {
    isValid: () => pieChartValid(config.value, id => w.port(id)),
    ports: () => config.value.portIds
})

const slices = computed(() => pieSlices(config.value, id => w.port(id)))
const disabled = computed(() => pieChartDisabled(config.value, id => w.port(id)))
const arcs = computed(() => pieArcs(slices.value, 50, 50 * CUTOUT))
const total = computed(() => pieTotalText(config.value, slices.value))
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
            class="absolute inset-0 flex items-center justify-center gap-[4cqmin] p-[6cqmin]"
            :class="{'opacity-40': disabled}"
            data-testid="pie-chart"
        >
            <div class="relative h-full min-w-0 flex-1">
                <svg viewBox="-50 -50 100 100" class="size-full" aria-hidden="true">
                    <path
                        v-for="(arc, index) in arcs"
                        :key="index"
                        :d="arc.path"
                        :style="{fill: resolveColor(arc.slice.color)}"
                        :opacity="arc.slice.faded ? 0.2 : 1"
                        stroke="var(--ui-bg-elevated)"
                        stroke-width="0.5"
                        data-testid="pie-slice"
                    >
                        <title>{{ `${arc.slice.label}: ${arc.slice.value}${config.unit}` }}</title>
                    </path>
                </svg>
                <span
                    v-if="total != null"
                    class="absolute inset-0 flex items-center justify-center truncate leading-none"
                    :style="{fontSize: '9cqmin', padding: '0 20%'}"
                    data-testid="pie-total"
                >{{ total }}</span>
            </div>
            <ul
                v-if="config.showLegend"
                class="flex max-w-[50%] shrink-0 flex-col gap-[1cqmin] text-muted"
                :style="{fontSize: '6cqmin'}"
                data-testid="pie-legend"
            >
                <li v-for="(slice, index) in slices" :key="index" class="flex items-center gap-[1.5cqmin]">
                    <span
                        class="inline-block size-[4cqmin] shrink-0 rounded-sm"
                        :style="{background: resolveColor(slice.color), opacity: slice.faded ? 0.2 : 1}"
                    />
                    <span class="truncate" data-testid="pie-legend-label">{{ slice.label }}</span>
                </li>
            </ul>
        </div>
    </WidgetFrame>
</template>
