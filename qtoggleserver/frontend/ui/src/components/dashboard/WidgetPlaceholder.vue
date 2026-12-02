<script setup lang="ts">
import type {DashboardWidget} from '@/api/types'
import {LABEL_FONT_SIZE} from '@/dashboard/layout'
import {strings} from '@/strings'

defineProps<{widget: DashboardWidget}>()
</script>

<template>
    <!-- Labels show as plain text: the old UI inserted them as HTML. -->
    <div
        class="flex size-full flex-col items-center justify-center overflow-hidden"
        :class="'rounded-md border border-dashed border-accented text-center text-muted'"
        :style="{fontSize: `${LABEL_FONT_SIZE}em`}"
        :title="strings.dashboard.widgetNotSupported"
    >
        <span class="truncate px-1 font-medium">{{ widget.label || widget.type }}</span>
        <span class="truncate px-1">{{ widget.type }}</span>
    </div>
</template>
