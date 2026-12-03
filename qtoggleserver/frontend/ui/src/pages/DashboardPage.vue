<script setup lang="ts">
import {computed, ref, useTemplateRef, watch} from 'vue'
import {useRoute, useRouter} from 'vue-router'

import {AccessLevel} from '@/api/access'
import {APIError} from '@/api/errors'
import type {DashboardPanel} from '@/api/types'
import GroupList from '@/components/dashboard/GroupList.vue'
import PanelSettings from '@/components/dashboard/PanelSettings.vue'
import PanelView from '@/components/dashboard/PanelView.vue'
import WidgetPicker from '@/components/dashboard/WidgetPicker.vue'
import {changeNode, nameTaken} from '@/dashboard/edit'
import {DEFAULT_PANEL_PREF, defaultPanelPath, isPanel, nameToId, pathOf, resolvePath} from '@/dashboard/tree'
import {useDataStore} from '@/stores/data'
import {useSessionStore} from '@/stores/session'
import {strings} from '@/strings'

const data = useDataStore()
const route = useRoute()
const router = useRouter()
const toast = useToast()
const session = useSessionStore()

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

// Only admins change the dashboard, which all users share. Edit mode ends when leaving the panel.
const canEdit = computed(() => session.accessLevel >= AccessLevel.Admin && isPanel(resolved.value?.node ?? null))
const editing = ref(false)
const settingsOpen = ref(false)
const pickerOpen = ref(false)
const panelView = useTemplateRef<InstanceType<typeof PanelView>>('panelView')

// Added once the picker has closed: its closing gives focus back to the page, which would close the config again.
let picked: string | null = null
function pickWidget(type: string): void {
    picked = type
    pickerOpen.value = false
}

function addPicked(): void {
    if (picked) {
        panelView.value?.add(picked)
        picked = null
    }
}
// By its string, since `panelPath` is a new array whenever the panels change, such as after each save. Empty panels
// open in edit mode, as in the old UI.
watch(() => panelPath.value.join('/'), () => {
    const node = resolved.value?.node
    editing.value = canEdit.value && node?.type === 'panel' && !node.widgets?.length
}, {immediate: true})

async function saveSettings(changes: {name: string, width: number, height: number}): Promise<void> {
    settingsOpen.value = false
    const path = panelPath.value
    const newPath = [...path.slice(0, -1), nameToId(changes.name)]
    const wasDefault = isDefault.value
    try {
        await data.savePanels(changeNode(data.panels, path, node => ({...node, ...changes})))
    }
    catch (e) {
        toast.add({title: strings.dashboard.saveFailed, description: e instanceof APIError ? e.pretty : String(e),
            color: 'error'})
        return
    }
    if (newPath.join('/') !== path.join('/')) {
        if (wasDefault) {
            data.setPref(DEFAULT_PANEL_PREF, newPath)
        }
        void router.replace(`/dashboard/${newPath.join('/')}`)
    }
}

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
            <div class="flex flex-wrap items-center gap-1">
                <template v-if="editing">
                    <UModal v-model:open="pickerOpen" :title="strings.dashboard.pickWidget" @after:leave="addPicked">
                        <UButton
                            icon="i-lucide-plus"
                            :label="strings.dashboard.addWidget"
                            variant="ghost"
                            size="sm"
                            data-testid="add-widget"
                        />
                        <template #body>
                            <WidgetPicker @pick="pickWidget" />
                        </template>
                    </UModal>
                    <UModal v-model:open="settingsOpen" :title="strings.dashboard.panelSettings">
                        <UButton
                            icon="i-lucide-settings-2"
                            :label="strings.dashboard.panelSettings"
                            variant="ghost"
                            size="sm"
                            data-testid="panel-settings-open"
                        />
                        <template #body>
                            <PanelSettings
                                :panel="resolved!.node as DashboardPanel"
                                :name-taken="name => nameTaken(data.panels, panelPath, name)"
                                @save="saveSettings"
                                @cancel="settingsOpen = false"
                            />
                        </template>
                    </UModal>
                </template>
                <UButton
                    v-if="canEdit"
                    :icon="editing ? 'i-lucide-check' : 'i-lucide-pencil'"
                    :label="editing ? strings.dashboard.done : strings.dashboard.edit"
                    :variant="editing ? 'solid' : 'ghost'"
                    size="sm"
                    data-testid="edit-toggle"
                    @click="editing = !editing"
                />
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
        </div>
        <template v-if="data.loaded && resolved">
            <PanelView
                v-if="isPanel(resolved.node)"
                ref="panelView"
                :key="panelPath.join('/')"
                :panel="resolved.node"
                :path="panelPath"
                :editing="editing"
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
