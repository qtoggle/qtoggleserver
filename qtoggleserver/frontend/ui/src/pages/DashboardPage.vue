<script setup lang="ts">
import {computed, watch} from 'vue'
import {useRoute, useRouter} from 'vue-router'

import GroupList from '@/components/dashboard/GroupList.vue'
import PanelView from '@/components/dashboard/PanelView.vue'
import {DEFAULT_PANEL_PREF, defaultPanelPath, isPanel, pathOf, resolvePath} from '@/dashboard/tree'
import {useDataStore} from '@/stores/data'
import {strings} from '@/strings'

const data = useDataStore()
const route = useRoute()
const router = useRouter()
const toast = useToast()

const ids = computed(() => {
    const param = route.params.path
    return Array.isArray(param) ? param : param ? [param] : []
})
const resolved = computed(() => resolvePath(data.panels, ids.value))
const panelPath = computed(() => pathOf(resolved.value?.trail ?? []))

const breadcrumbs = computed(() => [
    {label: strings.sections.dashboard, icon: 'i-lucide-layout-dashboard', to: '/dashboard'},
    ...(resolved.value?.trail ?? []).map((node, i) => ({
        label: node.name,
        to: `/dashboard/${panelPath.value.slice(0, i + 1).join('/')}`
    }))
])

const defaultPath = computed(() => defaultPanelPath(data.panels, data.getPref(DEFAULT_PANEL_PREF)))
const isDefault = computed(() => JSON.stringify(defaultPath.value) === JSON.stringify(panelPath.value))

function setDefault(): void {
    data.setPref(DEFAULT_PANEL_PREF, panelPath.value)
}

// Entering the dashboard opens the default panel, as in the old UI. Explicit paths don't.
watch(() => [route.name, data.loaded, defaultPath.value] as const, ([name, loaded, path]) => {
    if (name === 'home' && loaded && path) {
        void router.replace(`/dashboard/${path.join('/')}`)
    }
}, {immediate: true})

// A path that no longer exists, such as an old bookmark. A snapshot may predate a newer panel, so wait for the server.
watch(() => data.fromServer && !resolved.value, (missing) => {
    if (missing) {
        toast.add({title: strings.pageNotFound, color: 'error'})
        void router.replace('/dashboard')
    }
}, {immediate: true})
</script>

<template>
    <div class="flex h-full flex-col gap-4">
        <div class="flex flex-wrap items-center justify-between gap-2">
            <UBreadcrumb :items="breadcrumbs" data-testid="breadcrumbs" />
            <UButton
                v-if="isPanel(resolved?.node ?? null)"
                :icon="isDefault ? 'i-lucide-star' : 'i-lucide-star-off'"
                :label="isDefault ? strings.dashboard.isDefault : strings.dashboard.setDefault"
                :disabled="isDefault"
                variant="ghost"
                size="sm"
                data-testid="set-default"
                @click="setDefault"
            />
        </div>
        <template v-if="data.loaded && resolved">
            <PanelView
                v-if="isPanel(resolved.node)"
                :key="panelPath.join('/')"
                :panel="resolved.node"
                class="flex-1"
            />
            <!-- Keyed by path, so the search starts empty in each group. -->
            <GroupList
                v-else
                :key="panelPath.join('/')"
                :nodes="resolved.node?.children ?? data.panels"
                :path="panelPath"
            />
        </template>
    </div>
</template>
