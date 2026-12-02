<script setup lang="ts">
import type {DashboardWidget} from '@/api/types'

import AnalogWidget from './AnalogWidget.vue'

defineProps<{widget: DashboardWidget}>()
</script>

<template>
    <AnalogWidget :widget="widget" ticks-only />
</template>
