<script setup lang="ts">
import {useDashboard} from '@nuxt/ui/runtime/utils/dashboard.js'
import {computed, ref} from 'vue'

import {strings} from '@/strings'

// The sidebar's state lives in the dashboard group, which only its children can reach.
const {sidebarCollapsed} = useDashboard({sidebarCollapsed: ref(false)})
const tip = computed(() => sidebarCollapsed?.value ? strings.pageBar.expandSidebar : strings.pageBar.collapseSidebar)
</script>

<template>
    <UTooltip :text="tip">
        <UDashboardSidebarCollapse v-bind="$attrs" />
    </UTooltip>
</template>
