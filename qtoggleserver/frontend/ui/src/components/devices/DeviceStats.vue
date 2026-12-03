<script setup lang="ts">
import {computed} from 'vue'

import {deviceStats} from '@/devices/stats'
import type {DotTone, Tone} from '@/devices/stats'

const props = defineProps<{attrs: Record<string, unknown>}>()

const tiles = computed(() => deviceStats(props.attrs))

// Full class names, so Tailwind can find them.
const SQUARE: Record<Tone, string> = {
    primary: 'bg-primary/15 text-primary',
    warning: 'bg-warning/15 text-warning',
    error: 'bg-error/15 text-error'
}
const BAR: Record<Tone, string> = {primary: 'bg-primary', warning: 'bg-warning', error: 'bg-error'}
const DOT: Record<DotTone, string> = {info: 'bg-info', success: 'bg-success', warning: 'bg-warning', error: 'bg-error'}
const BAR_HEIGHTS = ['h-1.5', 'h-2.5', 'h-3.5', 'h-[1.125rem]']
</script>

<template>
    <div
        v-if="tiles.length"
        class="mb-8 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6"
        data-testid="device-stats"
    >
        <div
            v-for="tile in tiles"
            :key="tile.attr"
            class="flex min-w-0 items-start gap-3 rounded-lg border border-default bg-elevated/50 p-3"
            :data-testid="`stat-${tile.attr}`"
        >
            <span
                class="flex size-8 shrink-0 items-center justify-center rounded-md"
                :class="SQUARE[tile.tone]"
            >
                <UIcon :name="tile.icon" class="size-4" />
            </span>
            <div class="min-w-0 flex-1">
                <div class="truncate text-xs text-muted">
                    {{ tile.label }}
                </div>
                <div class="flex items-center gap-1.5 text-lg font-semibold tabular-nums text-highlighted">
                    <span data-testid="stat-value">{{ tile.text }}</span>
                    <span v-if="tile.unit" class="text-xs font-normal text-muted">{{ tile.unit }}</span>
                    <span
                        v-if="tile.dot"
                        class="size-2 rounded-full"
                        :class="DOT[tile.dot]"
                        data-testid="stat-dot"
                    />
                    <span v-if="tile.bars" class="ml-auto flex items-end gap-0.5" data-testid="stat-bars">
                        <span
                            v-for="n in 4"
                            :key="n"
                            class="w-1 rounded-sm"
                            :class="[BAR_HEIGHTS[n - 1], n <= tile.bars ? BAR[tile.tone] : 'bg-accented']"
                        />
                    </span>
                </div>
                <div v-if="tile.dbm != null" class="text-xs tabular-nums text-muted">
                    {{ tile.dbm }} dBm
                </div>
                <div
                    v-if="tile.percent != null"
                    class="mt-1.5 h-1 overflow-hidden rounded-full bg-accented"
                    data-testid="stat-meter"
                >
                    <div
                        class="h-full rounded-full transition-[width]"
                        :class="BAR[tile.tone]"
                        :style="{width: `${tile.percent}%`}"
                    />
                </div>
            </div>
        </div>
    </div>
</template>
