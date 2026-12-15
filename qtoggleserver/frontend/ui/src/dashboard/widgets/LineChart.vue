<script setup lang="ts">
import uPlot from 'uplot'
import {computed, ref, shallowRef, useTemplateRef, watch, watchEffect} from 'vue'

import type {HistorySample} from '@/api/endpoints'
import type {DashboardWidget} from '@/api/types'
import {useCellSize} from '@/components/dashboard/round'
import UPlotChart from '@/components/dashboard/UPlotChart.vue'
import WidgetFrame from '@/components/dashboard/WidgetFrame.vue'
import {config as serverConfig} from '@/config'
import {cssColor, cssColorAlpha} from '@/dashboard/chart-colors'
import {resolveColor} from '@/dashboard/colors'
import {CELL_PADDING, LABEL_FONT_SIZE} from '@/dashboard/layout'
import {fetchHistory} from '@/dashboard/history'
import {useDataStore} from '@/stores/data'
import {strings} from '@/strings'
import {deepEqual} from '@/utils/deep-equal'

import type {LineChartConfig} from './line-chart'
import {acceptLiveSample, lineChartConfig, lineChartPoints} from './line-chart'
import {widgetChartLayout} from './chart-axes'
import {portUsable, useWidget} from './use-widget'

const props = defineProps<{widget: DashboardWidget}>()

const data = useDataStore()
// Kept while equal, as each dashboard save brings new objects and a new config rebuilds the chart.
const config = computed((old?: LineChartConfig) => {
    const next = lineChartConfig(props.widget.config)
    return old && deepEqual(old, next) ? old : next
})
const valid = computed(() => serverConfig.history_enabled && portUsable(w.port(config.value.portId)))
const w = useWidget(() => props.widget, {isValid: () => valid.value, ports: () => [config.value.portId]})
const port = computed(() => w.port(config.value.portId))
const boolean = computed(() => port.value?.type === 'boolean')

const samples = shallowRef<HistorySample[]>([])
const now = ref(Date.now())
const loading = ref(false)
// Kept apart from the widget's error, which a value change clears; this one lasts until the next load.
const loadError = ref<string | null>(null)
let generation = 0

async function load(): Promise<void> {
    const current = ++generation
    samples.value = []
    loadError.value = null
    if (!valid.value) {
        return
    }

    loading.value = true
    const to = Date.now()
    const result = await w.track(fetchHistory(config.value.portId, to - config.value.interval, to))
    if (current === generation) {
        loading.value = false
        now.value = to
        samples.value = result ?? []
        loadError.value = result ? null : w.errorMessage.value
    }
}

// A server reload (after a reconnect, say) may have missed values, so it refetches too.
watch([() => config.value.portId, () => config.value.interval, valid, () => data.loadCount], load, {immediate: true})

watch(() => port.value?.value, (value) => {
    const timestamp = Date.now()
    if (loading.value || loadError.value || value == null || !valid.value ||
        !acceptLiveSample(samples.value.at(-1), timestamp, Number(port.value?.history_interval) || 0)) {
        return
    }
    const from = timestamp - config.value.interval
    samples.value = [...samples.value.filter(s => s.timestamp >= from), {timestamp, value}]
    now.value = timestamp
})

// Slide the window even when the value doesn't change, about one pixel's worth of time at a time.
watchEffect((onCleanup) => {
    const timer = setInterval(() => {
        now.value = Date.now()
    }, Math.max(1000, config.value.interval / 500))
    onCleanup(() => clearInterval(timer))
})

const xRange = computed<[number, number]>(() => [(now.value - config.value.interval) / 1000, now.value / 1000])
const plotData = computed<uPlot.AlignedData>(() => {
    // A value holds until it changes, so the line runs on to now.
    const value = port.value?.value
    const last = samples.value.at(-1)
    const shown = value != null && last && last.timestamp < now.value
        ? [...samples.value, {timestamp: now.value, value}]
        : samples.value
    const points = lineChartPoints(shown, config.value, boolean.value)
    return [points.map(p => p.x / 1000), points.map(p => p.y)]
})

function tooltip(index: number): string {
    const [xs, ys] = plotData.value
    const y = ys![index]
    const value = boolean.value ? (y ? strings.dashboard.on : strings.dashboard.off) : `${y}${config.value.unit}`
    return `${new Date(xs[index]! * 1000).toLocaleString()}: ${value}`
}

const content = useTemplateRef<HTMLElement>('content')
const {cell} = useCellSize(content)
// Labels as large as the widget's own, as in the old UI.
const fontSize = computed(() => Math.round(cell.value * LABEL_FONT_SIZE))

const options = computed<Omit<uPlot.Options, 'width' | 'height'>>(() => {
    const c = config.value
    const color = resolveColor(c.color)
    const layout = widgetChartLayout(fontSize.value, true)
    const yRange: uPlot.Scale.Range | undefined = boolean.value
        ? [-0.05, 1.05]
        : c.min == null && c.max == null ? undefined : (_u, min, max) => [c.min ?? min, c.max ?? max]

    return {
        legend: {show: false},
        padding: layout.padding,
        cursor: {drag: {x: false, y: false}},
        scales: {x: {time: true}, y: {range: yRange}},
        axes: [
            layout.x,
            boolean.value
                ? {...layout.y, splits: () => [0, 1], values: (_u, ticks) => ticks.map(v => v
                        ? strings.dashboard.on
                        : strings.dashboard.off)}
                : {...layout.y, values: (_u, ticks) => ticks.map(v => `${v}${c.unit}`)}
        ],
        series: [{}, {
            stroke: () => cssColor(color),
            width: 1.5,
            fill: c.fillArea ? () => cssColorAlpha(color, 0.2) : undefined,
            paths: boolean.value ? uPlot.paths.stepped!({align: 1}) : c.smoothLevel ? uPlot.paths.spline!() : undefined,
            points: {show: c.showDataPoints}
        }]
    }
})
</script>

<template>
    <WidgetFrame
        :label="widget.label"
        :state="loadError ? 'error' : w.state.value"
        :error-message="loadError ?? w.errorMessage.value"
        :interactive="w.interactive.value"
        has-frame
    >
        <div
            ref="content"
            class="absolute inset-0"
            :style="{padding: `${CELL_PADDING}em`}"
            data-testid="line-chart"
        >
            <UPlotChart
                v-if="valid && fontSize > 0"
                :options="options"
                :data="plotData"
                :x-range="xRange"
                :tooltip="tooltip"
            />
        </div>
    </WidgetFrame>
</template>
