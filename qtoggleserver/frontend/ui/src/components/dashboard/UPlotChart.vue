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
}>()

const box = ref<HTMLElement | null>(null)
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
    const {width, height} = box.value!.getBoundingClientRect()
    chart = new uPlot({...props.options, width, height}, props.data, box.value!)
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
    <div ref="box" class="size-full overflow-hidden" />
</template>
