<script setup lang="ts">
import {useElementSize} from '@vueuse/core'
import {computed, useTemplateRef} from 'vue'

import type {DashboardPanel} from '@/api/types'
import {isSmallScreen, mobileScreenMode} from '@/client-settings'
import {CELL_SPACING, computeCellSize, DEFAULT_PANEL_HEIGHT, DEFAULT_PANEL_WIDTH} from '@/dashboard/layout'

import '@/dashboard/widgets'

import WidgetHost from './WidgetHost.vue'

const props = defineProps<{panel: DashboardPanel}>()

const room = useTemplateRef<HTMLElement>('room')
const {width, height} = useElementSize(room)

const columns = computed(() => props.panel.width ?? DEFAULT_PANEL_WIDTH)
const rows = computed(() => props.panel.height ?? DEFAULT_PANEL_HEIGHT)
const cellSize = computed(() => {
    // Read so a changed setting recomputes the size.
    void mobileScreenMode.value
    return computeCellSize({
        width: width.value, height: height.value, columns: columns.value, rows: rows.value,
        smallScreen: isSmallScreen()
    })
})
</script>

<template>
    <div ref="room" class="flex h-full min-h-0 justify-center" data-testid="panel-room">
        <!-- Everything inside is sized in em, one em being a cell, as in the old UI. -->
        <div
            v-if="cellSize > 0"
            class="relative shrink-0 rounded-lg bg-elevated/50"
            :style="{fontSize: `${cellSize}px`, width: `${columns}em`, height: `${rows}em`}"
            data-testid="panel-grid"
            :data-cell-size="cellSize"
        >
            <div
                v-for="widget in panel.widgets ?? []"
                :key="widget.id"
                class="absolute"
                :style="{
                    left: `${widget.left + CELL_SPACING}em`,
                    top: `${widget.top + CELL_SPACING}em`,
                    width: `${(widget.width ?? 1) - 2 * CELL_SPACING}em`,
                    height: `${(widget.height ?? 1) - 2 * CELL_SPACING}em`
                }"
                :data-widget="widget.id"
            >
                <WidgetHost :widget="widget" />
            </div>
        </div>
    </div>
</template>
