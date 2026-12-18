<script setup lang="ts">
// A uPlot chart that fills its parent, follows its size, and redraws when the theme changes.
import 'uplot/dist/uPlot.min.css'

import uPlot from 'uplot'
import {onBeforeUnmount, onMounted, ref, watch} from 'vue'

const props = defineProps<{
    options: Omit<uPlot.Options, 'width' | 'height'>
    data: uPlot.AlignedData
    /** The x range to show, in seconds; uPlot fits the data otherwise. */
    xRange?: [number, number]
    /** The hover text for a data point; no tooltip without it. */
    tooltip?: (index: number) => string
}>()

const box = ref<HTMLElement | null>(null)
const tip = ref<{text: string, left: number, top: number} | null>(null)
let chart: uPlot | null = null
let resize: ResizeObserver | null = null
let theme: MutationObserver | null = null

function applyRange(): void {
    if (chart && props.xRange) {
        chart.setScale('x', {min: props.xRange[0], max: props.xRange[1]})
    }
}

function create(): void {
    chart?.destroy()
    chart = null
    // New options can arrive in the same tick the chart goes away, as when a widget's port changes.
    if (!box.value) {
        return
    }
    const {width, height} = box.value.getBoundingClientRect()
    const setCursor = (u: uPlot): void => {
        const index = u.cursor.idx
        tip.value = props.tooltip && index != null && u.cursor.left! >= 0
            ? {
                    text: props.tooltip(index),
                    left: u.cursor.left! + u.over.offsetLeft,
                    top: u.cursor.top! + u.over.offsetTop
                }
            : null
    }
    const hooks = {...props.options.hooks, setCursor: [...props.options.hooks?.setCursor ?? [], setCursor]}
    chart = new uPlot({...props.options, hooks, width, height}, props.data, box.value)
    applyRange()
}

onMounted(() => {
    create()
    resize = new ResizeObserver(([entry]) => {
        chart?.setSize({width: entry!.contentRect.width, height: entry!.contentRect.height})
    })
    resize.observe(box.value!)
    // Colors are read at draw time, so a redraw is enough to follow light or dark mode.
    theme = new MutationObserver(() => chart?.redraw(false))
    theme.observe(document.documentElement, {attributes: true, attributeFilter: ['class', 'style']})
})

onBeforeUnmount(() => {
    resize?.disconnect()
    theme?.disconnect()
    chart?.destroy()
    chart = null
})

watch(() => props.options, create)
watch(() => props.data, (data) => {
    chart?.setData(data, !props.xRange)
    applyRange()
})
watch(() => props.xRange, applyRange)
</script>

<template>
    <div class="relative size-full">
        <div ref="box" class="size-full overflow-hidden" />
        <div
            v-if="tip"
            class="pointer-events-none absolute z-10 -translate-x-1/2 -translate-y-[130%] whitespace-nowrap rounded-md
                bg-inverted px-2 py-1 text-xs text-inverted shadow"
            :style="{left: `${tip.left}px`, top: `${tip.top}px`}"
            data-testid="chart-tooltip"
        >
            {{ tip.text }}
        </div>
    </div>
</template>

<style>
/* uPlot's own gray is lost on a dark theme. */
.u-select {
    background: color-mix(in oklab, var(--ui-primary) 20%, transparent);
    border-inline: 1px solid var(--ui-primary);
}
</style>
