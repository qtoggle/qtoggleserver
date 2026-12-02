<script setup lang="ts">
import {computed} from 'vue'

import type {DashboardWidget} from '@/api/types'
import {findWidget} from '@/dashboard/widgets/registry'

import WidgetPlaceholder from './WidgetPlaceholder.vue'

const props = defineProps<{widget: DashboardWidget}>()

const definition = computed(() => findWidget(props.widget.type))
</script>

<template>
    <component :is="definition.component" v-if="definition" :widget="widget" />
    <WidgetPlaceholder v-else :widget="widget" />
</template>
