<script setup lang="ts">
import uPlot from 'uplot'
import {computed, ref, shallowRef, useTemplateRef, watch, watchEffect} from 'vue'

import type {HistorySample} from '@/api/endpoints'
import {inBackground} from '@/api/client'
import {getPortHistoryAt} from '@/api/endpoints'
import type {DashboardWidget} from '@/api/types'
import {useCellSize} from '@/components/dashboard/round'
import UPlotChart from '@/components/dashboard/UPlotChart.vue'
import WidgetFrame from '@/components/dashboard/WidgetFrame.vue'
import {config as serverConfig} from '@/config'
import {cssColor} from '@/dashboard/chart-colors'
import {resolveColor} from '@/dashboard/colors'
import {CELL_PADDING, LABEL_FONT_SIZE} from '@/dashboard/layout'
import {fetchHistory} from '@/dashboard/history'
import {useDataStore} from '@/stores/data'
import {deepEqual} from '@/utils/deep-equal'

import type {BarChartConfig} from './bar-chart'
import {barChartConfig, barValues, groupEdges, groupLabel, usesEdgeValues} from './bar-chart'
import {cfgString} from './config'
import {acceptLiveSample} from './line-chart'
import {widgetChartLayout} from './chart-axes'
import {portUsable, useWidget} from './use-widget'

const props = defineProps<{widget: DashboardWidget}>()

const data = useDataStore()
const portId = computed(() => cfgString(props.widget.config, 'portId'))
const valid = computed(() => serverConfig.history_enabled && portUsable(w.port(portId.value)))
const w = useWidget(() => props.widget, {isValid: () => valid.value, ports: () => [portId.value]})
const port = computed(() => w.port(portId.value))
const boolean = computed(() => port.value?.type === 'boolean')
// Kept while equal, as each dashboard save brings new objects and a new config rebuilds the chart.
const config = computed((old?: BarChartConfig) => {
    const next = barChartConfig(props.widget.config, boolean.value)
    return old && deepEqual(old, next) ? old : next
})

const now = ref(Date.now())
const edges = shallowRef<number[]>([])
watchEffect(() => {
    // Replaced only when the groups move on, so the chart isn't rebuilt on every tick.
    const next = groupEdges(config.value.groups, now.value)
    if (next.join() !== edges.value.join()) {
        edges.value = next
    }
})
const samples = shallowRef<(HistorySample | null)[]>([])
const loading = ref(false)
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
    const {portId: id, info} = config.value
    const result = await w.track(usesEdgeValues(info)
        ? inBackground(() => getPortHistoryAt(id, edges.value))
        : fetchHistory(id, edges.value[0]!, Date.now()))
    if (current === generation) {
        loading.value = false
        samples.value = result ?? []
        loadError.value = result ? null : w.errorMessage.value
    }
}

// Groups move on when the current one ends, so that refetches as well.
watch([() => config.value.portId, () => config.value.info, valid, () => data.loadCount, edges], load,
    {immediate: true})

watch(() => port.value?.value, (value) => {
    const timestamp = Date.now()
    if (loading.value || loadError.value || value == null || !valid.value) {
        return
    }
    if (usesEdgeValues(config.value.info)) {
        // The last edge is in the future, so its value is the current one.
        samples.value = [...samples.value.slice(0, -1), {timestamp, value}]
    }
    else if (acceptLiveSample(samples.value.at(-1) ?? undefined, timestamp,
        Number(port.value?.history_interval) || 0)) {
        samples.value = [...samples.value, {timestamp, value}]
    }
})

// The current bar's on or off time grows, and groups move on, even without new values.
watchEffect((onCleanup) => {
    const span = edges.value.at(-1)! - edges.value.at(-2)!
    const timer = setInterval(() => {
        now.value = Date.now()
    }, Math.min(60000, Math.max(1000, span / 100)))
    onCleanup(() => clearInterval(timer))
})

const labels = computed(() => edges.value.slice(0, -1).map(e => groupLabel(e, config.value.groups.unit)))
const plotData = computed<uPlot.AlignedData>(() => {
    const values = barValues(config.value, edges.value, samples.value, now.value)
    return [values.map((_, i) => i), values]
})

function tooltip(index: number): string {
    return `${labels.value[index]}: ${plotData.value[1]![index]}${config.value.unit}`
}

const content = useTemplateRef<HTMLElement>('content')
const {cell} = useCellSize(content)
// Labels as large as the widget's own, as in the old UI.
const fontSize = computed(() => Math.round(cell.value * LABEL_FONT_SIZE))

const options = computed<Omit<uPlot.Options, 'width' | 'height'>>(() => {
    const c = config.value
    const color = resolveColor(c.color)
    const count = labels.value.length
    const layout = widgetChartLayout(fontSize.value, false)
    const names = labels.value

    return {
        legend: {show: false},
        padding: layout.padding,
        cursor: {drag: {x: false, y: false}},
        scales: {
            x: {time: false, range: [-0.5, count - 0.5]},
            y: {range: (_u, min, max) => {
                const low = c.min ?? Math.min(0, min)
                const high = c.max ?? Math.max(0, max)
                return [low, high > low ? high : low + 1]
            }}
        },
        axes: [
            {
                ...layout.x,
                grid: {show: false},
                // Leave out labels that would overlap, keeping every n-th one.
                splits: (u) => {
                    const every = Math.ceil(count * fontSize.value * 4 / Math.max(1, u.bbox.width / devicePixelRatio))
                    return names.map((_, i) => i).filter(i => i % every === 0)
                },
                values: (_u, ticks) => ticks.map(i => names[i] ?? '')
            },
            {...layout.y, values: (_u, ticks) => ticks.map(v => `${v}${c.unit}`)}
        ],
        series: [{}, {
            stroke: () => cssColor(color),
            fill: () => cssColor(color),
            paths: uPlot.paths.bars!({size: [0.7, Infinity]}),
            points: {show: false}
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
            data-testid="bar-chart"
        >
            <UPlotChart
                v-if="valid && fontSize > 0"
                :options="options"
                :data="plotData"
                :tooltip="tooltip"
            />
        </div>
    </WidgetFrame>
</template>
