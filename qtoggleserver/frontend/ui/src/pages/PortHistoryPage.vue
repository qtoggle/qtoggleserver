<script setup lang="ts">
import uPlot from 'uplot'
import {computed, onBeforeUnmount, ref, shallowRef, watch, watchEffect} from 'vue'
import {useRoute, useRouter} from 'vue-router'

import type {HistorySample} from '@/api/endpoints'
import ResponsivePopover from '@/components/ResponsivePopover.vue'
import SegmentedControl from '@/components/SegmentedControl.vue'
import UPlotChart from '@/components/dashboard/UPlotChart.vue'
import PortChips from '@/components/ports/PortChips.vue'
import StatusDot from '@/components/ports/StatusDot.vue'
import {config} from '@/config'
import {chartAxis, cssColor, cssColorAlpha} from '@/dashboard/chart-colors'
import {fetchHistory, TooMuchHistoryError} from '@/dashboard/history'
import {acceptLiveSample} from '@/dashboard/widgets/line-chart'
import type {OptionName, TimeRange} from '@/ports/history'
import {
    INITIAL_WINDOW, historyPoints, nextRange, optionPath, optionsPath, panRange, previousRange, readOptions,
    resizeRange, showPoints, TIME_WINDOWS, windowForSpan, withMargin, zoomRange
} from '@/ports/history'
import {localId, portStatus} from '@/ports/ports'
import {useDataStore} from '@/stores/data'
import {formatText} from '@/utils/format'
import {usePageTitle} from '@/utils/page-title'
import {strings} from '@/strings'

const t = strings.ports.history

const data = useDataStore()
const route = useRoute()
const router = useRouter()
const toast = useToast()

const param = (name: string): string | null => {
    const value = route.params[name]
    return typeof value === 'string' ? value : null
}
const deviceName = computed(() => param('device'))
const isMain = computed(() => !!deviceName.value && deviceName.value === data.mainDevice?.name)
const slave = computed(() => (deviceName.value && data.slaves[deviceName.value]) || null)
const fullId = computed(() => {
    const id = param('port')
    if (!id) {
        return null
    }

    return isMain.value ? id : slave.value ? `${slave.value.name}.${id}` : null
})
const port = computed(() => (fullId.value && data.ports[fullId.value]) || null)
const boolean = computed(() => port.value?.type === 'boolean')
const unit = computed(() => (boolean.value ? '' : port.value?.unit) || '')

const deviceLabel = computed(() => isMain.value
    ? data.mainDevice?.display_name || data.mainDevice?.name
    : slave.value?.attrs?.display_name || slave.value?.name)
const title = computed(() => port.value ? port.value.display_name || localId(port.value.id, slave.value) : '')
const listPath = computed(() => deviceName.value ? `/ports/${encodeURIComponent(deviceName.value)}` : '/ports')
const portPath = computed(() => `${listPath.value}/${encodeURIComponent(param('port') ?? '')}`)
usePageTitle(() => title.value && formatText(t.pageTitle, {port: title.value}))

const breadcrumbs = computed(() => [
    {label: strings.sections.ports, icon: 'i-bi-plug', to: '/ports'},
    ...(config.slaves_enabled && deviceLabel.value ? [{label: deviceLabel.value, to: listPath.value}] : []),
    ...(title.value ? [{label: title.value, to: portPath.value}] : []),
    {label: t.title}
])

watch(() => data.fromServer && !port.value, (missing) => {
    if (missing) {
        toast.add({title: strings.pageNotFound, color: 'error'})
        void router.replace(isMain.value || slave.value ? listPath.value : '/ports')
    }
}, {immediate: true})

// Options, saved per port in the prefs the old UI uses.
const options = computed(() => readOptions(
    port.value && data.getPref(optionsPath(port.value.id)),
    port.value ?? {type: 'number'}
))

function setOption(name: OptionName, value: unknown): void {
    if (port.value) {
        data.setPref(optionPath(port.value.id, name), value)
    }
}

const pointModes = [
    {label: t.pointsOff, value: 'off'},
    {label: t.pointsAuto, value: 'auto'},
    {label: t.pointsOn, value: 'on'}
]
const pointMode = computed({
    get: () => options.value.showDataPoints === null ? 'auto' : options.value.showDataPoints ? 'on' : 'off',
    set: value => setOption('showDataPoints', value === 'auto' ? null : value === 'on')
})

// The limits are typed text; only a number or an empty field is saved.
const limitText = ref({min: '', max: ''})
function syncLimits(): void {
    limitText.value = {min: String(options.value.min ?? ''), max: String(options.value.max ?? '')}
}
function setLimit(name: 'min' | 'max', text: string): void {
    limitText.value[name] = text
    const value = text.trim() === '' ? null : Number(text)
    if (value === null || Number.isFinite(value)) {
        setOption(name, value)
    }
}
watch(() => port.value?.id, syncLimits, {immediate: true})

// The range shown. A live range ends at now and follows it.
const range = ref<TimeRange>({from: Date.now() - INITIAL_WINDOW, to: Date.now()})
const live = ref(true)
const windowChoice = computed(() => windowForSpan(range.value.to - range.value.from))
const windowItems = TIME_WINDOWS.map(value => ({label: t.windows[value]!, short: t.windowsShort[value]!, value}))
const isInitial = computed(() => live.value && windowChoice.value === INITIAL_WINDOW / 1000 &&
    Math.abs(range.value.to - range.value.from - INITIAL_WINDOW) < 1000)

const samples = shallowRef<HistorySample[]>([])
const loading = ref(false)
const loadError = ref<string | null>(null)
let generation = 0
let fetchTimer: ReturnType<typeof setTimeout> | undefined

async function load(): Promise<void> {
    const current = ++generation
    const id = fullId.value
    if (!id || !config.history_enabled) {
        return
    }

    loading.value = true
    const {from, to} = withMargin(range.value)
    try {
        const result = await fetchHistory(id, from, to)
        if (current === generation) {
            samples.value = result
            loadError.value = null
        }
    }
    catch (e) {
        if (current !== generation) {
            return
        }
        if (e instanceof TooMuchHistoryError) {
            toast.add({title: e.message, color: 'warning'})
        }
        else {
            console.error('history load failed', e)
            loadError.value = e instanceof Error ? e.message : t.loadFailed
        }
    }
    finally {
        if (current === generation) {
            loading.value = false
        }
    }
}

// Changes that come in a burst, such as wheel zoom steps, fetch once.
function loadSoon(delay = 250): void {
    clearTimeout(fetchTimer)
    loading.value = true
    fetchTimer = setTimeout(() => void load(), delay)
}

function show(next: TimeRange, keepLive = false): void {
    range.value = next
    live.value = keepLive || next.to >= Date.now() - 1000
    loadSoon()
}

const windowMs = (): number => (windowChoice.value ?? 0) * 1000 || range.value.to - range.value.from

function chooseWindow(seconds: number): void {
    show(resizeRange(range.value, seconds * 1000), live.value)
}
const goPrevious = (): void => show(previousRange(range.value, windowMs()))
const goNext = (): void => show(nextRange(range.value, windowMs(), Date.now()))
const goNow = (): void => show({from: Date.now() - windowMs(), to: Date.now()}, true)
const resetZoom = (): void => show({from: Date.now() - INITIAL_WINDOW, to: Date.now()}, true)

// The first load waits for the port to be known.
watch([fullId, () => data.loadCount], () => {
    samples.value = []
    loadError.value = null
    void load()
}, {immediate: true})

onBeforeUnmount(() => {
    clearTimeout(fetchTimer)
    generation++
})

// A live range slides along with time, a pixel's worth at a time.
const now = ref(Date.now())
const span = computed(() => range.value.to - range.value.from)
watchEffect((onCleanup) => {
    if (!live.value) {
        return
    }
    const timer = setInterval(() => {
        const current = Date.now()
        now.value = current
        range.value = {from: current - span.value, to: current}
    }, Math.max(1000, span.value / 500))
    onCleanup(() => clearInterval(timer))
})

// New values of the port extend a live chart.
watch(() => port.value?.value, (value) => {
    const timestamp = Date.now()
    if (!live.value || loading.value || loadError.value || value == null ||
        !acceptLiveSample(samples.value.at(-1), timestamp, Number(port.value?.history_interval) || 0)) {
        return
    }
    // Samples that slid out of view go, so a page left open for days doesn't keep growing. The last one before the
    // range stays, as the line starts from it.
    const inView = samples.value.findIndex(sample => sample.timestamp >= range.value.from)
    const first = inView < 0 ? samples.value.length - 1 : inView - 1
    samples.value = [...samples.value.slice(Math.max(0, first)), {timestamp, value}]
})

const plotted = computed(() => {
    // A value holds until it changes, so a live line runs on to now.
    const value = port.value?.value
    const last = samples.value.at(-1)
    const shown = live.value && value != null && last && last.timestamp < now.value
        ? [...samples.value, {timestamp: now.value, value}]
        : samples.value
    return historyPoints(shown, options.value, boolean.value)
})
const plotData = computed<uPlot.AlignedData>(() => [plotted.value.map(p => p.x / 1000), plotted.value.map(p => p.y)])
const xRange = computed<[number, number]>(() => [range.value.from / 1000, range.value.to / 1000])
const empty = computed(() => !loading.value && !loadError.value && samples.value.length === 0)

function formatValue(y: number): string {
    return boolean.value ? (y ? t.on : t.off) : `${y}${unit.value}`
}

function tooltip(index: number): string {
    const [xs, ys] = plotData.value
    return `${new Date(xs[index]! * 1000).toLocaleString()}: ${formatValue(ys![index]!)}`
}

const chartOptions = computed<Omit<uPlot.Options, 'width' | 'height'>>(() => {
    const o = options.value
    const color = 'var(--ui-primary)'
    const {fontSize, ...axis} = chartAxis()
    const yRange: uPlot.Scale.Range | undefined = boolean.value
        ? [-0.05, 1.05]
        : o.min === null && o.max === null ? undefined : (_u, min, max) => [o.min ?? min, o.max ?? max]

    return {
        legend: {show: false},
        cursor: {drag: {x: true, y: false, setScale: false}},
        scales: {x: {time: true}, y: {range: yRange}},
        axes: [
            axis,
            boolean.value
                ? {...axis, splits: () => [0, 1], values: (_u, ticks) => ticks.map(v => formatValue(v))}
                : {...axis, size: fontSize * 5.5, values: (_u, ticks) => ticks.map(v => `${v}${unit.value}`)}
        ],
        series: [{}, {
            stroke: () => cssColor(color),
            width: 2,
            fill: o.fillArea ? () => cssColorAlpha(color, 0.2) : undefined,
            paths: boolean.value
                ? uPlot.paths.stepped!({align: 1})
                : o.smooth ? uPlot.paths.spline!() : undefined,
            points: {show: (_u, _i, from, to) => showPoints(o.showDataPoints, (to ?? 0) - (from ?? 0) + 1)}
        }],
        hooks: {
            setSelect: [(u) => {
                if (u.select.width < 5) {
                    return
                }
                const from = u.posToVal(u.select.left, 'x') * 1000
                const to = u.posToVal(u.select.left + u.select.width, 'x') * 1000
                u.setSelect({left: 0, top: 0, width: 0, height: 0}, false)
                show(zoomTo({from, to}))
            }]
        }
    }
})

function zoomTo(next: TimeRange): TimeRange {
    return {from: Math.round(next.from), to: Math.round(Math.min(next.to, Date.now()))}
}

// Wheel zoom and drag panning. Touch screens do not zoom by dragging, so a drag pans there.
const stage = ref<HTMLElement | null>(null)

function anchorAt(clientX: number): number {
    const rect = (stage.value?.querySelector('.u-over') ?? stage.value)?.getBoundingClientRect()
    return rect && rect.width ? Math.min(1, Math.max(0, (clientX - rect.left) / rect.width)) : 0.5
}

function onWheel(event: WheelEvent): void {
    event.preventDefault()
    const horizontal = event.shiftKey || Math.abs(event.deltaX) > Math.abs(event.deltaY)
    const delta = horizontal ? event.deltaX || event.deltaY : event.deltaY
    const next = horizontal
        ? panRange(range.value, Math.sign(delta) * 0.1, Date.now())
        : zoomRange(range.value, delta > 0 ? 1.25 : 0.8, anchorAt(event.clientX), Date.now())
    range.value = next
    live.value = next.to >= Date.now() - 1000
    loadSoon()
}

let touchX: number | null = null
function onPointerDown(event: PointerEvent): void {
    touchX = event.pointerType === 'touch' ? event.clientX : null
}
function onPointerUp(event: PointerEvent): void {
    if (touchX === null || event.pointerType !== 'touch') {
        return
    }
    const width = stage.value?.getBoundingClientRect().width || 1
    const fraction = (touchX - event.clientX) / width
    touchX = null
    if (Math.abs(fraction) > 0.05) {
        show(panRange(range.value, fraction, Date.now()))
    }
}
</script>

<template>
    <div class="flex h-full flex-col gap-4">
        <UBreadcrumb :items="breadcrumbs" data-testid="breadcrumbs" />
        <template v-if="port">
            <h1 class="flex items-center gap-2 text-xl font-semibold" data-testid="port-title">
                <StatusDot :status="portStatus(port, slave)" />
                <PortChips
                    :type="port.type"
                    :writable="!!port.writable"
                    :virtual="!!port.virtual"
                    size="md"
                />
                <span class="min-w-0 truncate">{{ title }}</span>
            </h1>
            <p v-if="!config.history_enabled" class="py-16 text-center text-muted" data-testid="no-history">
                {{ t.noHistory }}
            </p>
            <template v-else>
                <div class="flex flex-wrap items-center gap-2" data-testid="history-toolbar">
                    <UFieldGroup>
                        <UButton
                            icon="i-bi-chevron-left"
                            color="neutral"
                            variant="subtle"
                            :aria-label="t.previous"
                            data-testid="history-previous"
                            @click="goPrevious"
                        />
                        <UButton
                            icon="i-bi-chevron-right"
                            color="neutral"
                            variant="subtle"
                            :aria-label="t.next"
                            data-testid="history-next"
                            @click="goNext"
                        />
                    </UFieldGroup>
                    <UFieldGroup class="hidden md:inline-flex" data-testid="history-windows">
                        <UButton
                            v-for="item in windowItems"
                            :key="item.value"
                            :label="item.short"
                            :title="item.label"
                            color="neutral"
                            :variant="windowChoice === item.value ? 'solid' : 'subtle'"
                            :data-testid="`history-window-${item.value}`"
                            @click="chooseWindow(item.value)"
                        />
                    </UFieldGroup>
                    <USelect
                        :model-value="windowChoice ?? undefined"
                        :items="windowItems.map(i => ({label: i.label, value: i.value}))"
                        :placeholder="t.custom"
                        :aria-label="t.window"
                        class="w-36 md:hidden"
                        data-testid="history-window-select"
                        @update:model-value="chooseWindow($event as number)"
                    />
                    <UButton
                        :label="t.now"
                        icon="i-bi-clock-history"
                        color="neutral"
                        variant="subtle"
                        :disabled="live"
                        data-testid="history-now"
                        @click="goNow"
                    />
                    <UButton
                        :label="t.resetZoom"
                        icon="i-bi-zoom-out"
                        color="neutral"
                        variant="subtle"
                        :disabled="isInitial"
                        data-testid="history-reset"
                        @click="resetZoom"
                    />
                    <div class="ml-auto">
                        <ResponsivePopover :title="t.options" @update:open="$event && syncLimits()">
                            <UButton
                                :label="t.options"
                                icon="i-bi-sliders"
                                color="neutral"
                                variant="subtle"
                                data-testid="history-options"
                            />
                            <template #content>
                                <div class="flex w-full flex-col gap-4 md:w-72" data-testid="history-options-form">
                                    <USwitch
                                        v-if="!boolean"
                                        :model-value="options.smooth"
                                        :label="t.smooth"
                                        data-testid="history-option-smooth"
                                        @update:model-value="setOption('smooth', $event)"
                                    />
                                    <USwitch
                                        :model-value="options.fillArea"
                                        :label="t.fillArea"
                                        data-testid="history-option-fill"
                                        @update:model-value="setOption('fillArea', $event)"
                                    />
                                    <UFormField :label="t.showDataPoints">
                                        <SegmentedControl
                                            v-model="pointMode"
                                            :items="pointModes"
                                            data-testid="history-option-points"
                                        />
                                    </UFormField>
                                    <template v-if="!boolean">
                                        <UFormField :label="t.max" :description="t.limitDescription">
                                            <UInput
                                                :model-value="limitText.max"
                                                type="number"
                                                step="any"
                                                class="w-full"
                                                data-testid="history-option-max"
                                                @update:model-value="setLimit('max', String($event ?? ''))"
                                            />
                                        </UFormField>
                                        <UFormField :label="t.min" :description="t.limitDescription">
                                            <UInput
                                                :model-value="limitText.min"
                                                type="number"
                                                step="any"
                                                class="w-full"
                                                data-testid="history-option-min"
                                                @update:model-value="setLimit('min', String($event ?? ''))"
                                            />
                                        </UFormField>
                                    </template>
                                </div>
                            </template>
                        </ResponsivePopover>
                    </div>
                </div>
                <div
                    ref="stage"
                    class="relative min-h-64 flex-1 touch-pan-y rounded-lg border border-default p-2"
                    data-testid="history-chart"
                    @wheel="onWheel"
                    @pointerdown="onPointerDown"
                    @pointerup="onPointerUp"
                >
                    <UPlotChart
                        :options="chartOptions"
                        :data="plotData"
                        :x-range="xRange"
                        :tooltip="tooltip"
                    />
                    <p
                        v-if="empty"
                        class="pointer-events-none absolute inset-0 flex items-center justify-center text-muted"
                        data-testid="history-empty"
                    >
                        {{ t.noData }}
                    </p>
                    <div
                        v-if="loading"
                        class="absolute right-3 top-3 text-muted"
                        :title="t.loading"
                        data-testid="history-loading"
                    >
                        <UIcon name="i-bi-arrow-repeat" class="size-5 animate-spin" />
                    </div>
                    <div
                        v-if="loadError"
                        class="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-default/80"
                        data-testid="history-error"
                    >
                        <p class="text-error">
                            {{ t.loadFailed }}
                        </p>
                        <UButton
                            :label="t.retry"
                            color="neutral"
                            variant="subtle"
                            @click="load()"
                        />
                    </div>
                </div>
                <p class="text-center text-xs text-muted">
                    {{ t.zoomHint }}
                </p>
            </template>
        </template>
    </div>
</template>
