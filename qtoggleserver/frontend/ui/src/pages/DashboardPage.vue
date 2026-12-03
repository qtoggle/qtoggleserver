<script setup lang="ts">
import {computed, ref, useTemplateRef, watch} from 'vue'
import {useRoute, useRouter} from 'vue-router'

import {AccessLevel} from '@/api/access'
import type {DashboardNode, DashboardPanel} from '@/api/types'
import ConfirmButton from '@/components/ConfirmButton.vue'
import GroupList from '@/components/dashboard/GroupList.vue'
import NodeForm from '@/components/dashboard/NodeForm.vue'
import PanelSettings from '@/components/dashboard/PanelSettings.vue'
import PanelView from '@/components/dashboard/PanelView.vue'
import WidgetPicker from '@/components/dashboard/WidgetPicker.vue'
import {addNode, changeNode, nameTaken} from '@/dashboard/edit'
import {DEFAULT_PANEL_HEIGHT, DEFAULT_PANEL_WIDTH} from '@/dashboard/layout'
import {DEFAULT_PANEL_PREF, defaultPanelPath, isPanel, nameToId, pathOf, resolvePath} from '@/dashboard/tree'
import {useDataStore} from '@/stores/data'
import {useSessionStore} from '@/stores/session'
import {strings} from '@/strings'
import {usePageTitle} from '@/utils/page-title'
import {useErrorToast} from '@/utils/use-error-toast'
import {useDialogHistory} from '@/utils/dialog-history'

const data = useDataStore()
const route = useRoute()
const router = useRouter()
const toast = useToast()
const showError = useErrorToast()
const session = useSessionStore()

const ids = computed(() => {
    const param = route.params.path
    return Array.isArray(param) ? param : param ? [param] : []
})
const resolved = computed(() => resolvePath(data.panels, ids.value))
const panelPath = computed(() => pathOf(resolved.value?.trail ?? []))
usePageTitle(() => resolved.value?.trail.at(-1)?.name)

const breadcrumbs = computed(() => [
    {label: strings.sections.dashboard, icon: 'i-lucide-layout-dashboard', to: '/dashboard'},
    ...(resolved.value?.trail ?? []).map((node, i) => ({
        label: node.name,
        to: `/dashboard/${panelPath.value.slice(0, i + 1).join('/')}`
    }))
])

const defaultPath = computed(() => defaultPanelPath(data.panels, data.getPref(DEFAULT_PANEL_PREF)))
const isDefault = computed(() => JSON.stringify(defaultPath.value) === JSON.stringify(panelPath.value))

// Only admins change the dashboard, which all users share. Edit mode ends when leaving the panel. Changes wait for
// the server's dashboard: saving over a snapshot or an empty one would drop the panels missing from it.
const isAdmin = computed(() => session.accessLevel >= AccessLevel.Admin && data.fromServer)
const canEdit = computed(() => isAdmin.value && isPanel(resolved.value?.node ?? null))
const editing = ref(false)
const settingsOpen = ref(false)
const addOpen = ref(false)
const renameOpen = ref(false)
const parentPath = computed(() => panelPath.value.slice(0, -1))
const pickerOpen = ref(false)
// As in the old UI, another client's change to the dashboard ends editing.
watch(() => data.externalDashboardChanges, () => {
    editing.value = false
    pickerOpen.value = false
    settingsOpen.value = false
})
useDialogHistory(() => pickerOpen.value, () => {
    pickerOpen.value = false
})
useDialogHistory(() => settingsOpen.value, () => {
    settingsOpen.value = false
})
useDialogHistory(() => addOpen.value, () => {
    addOpen.value = false
})
useDialogHistory(() => renameOpen.value, () => {
    renameOpen.value = false
})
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
// open in edit mode, as in the old UI, also when editing becomes possible only after the server's data arrives.
watch([() => panelPath.value.join('/'), canEdit], () => {
    const node = resolved.value?.node
    editing.value = canEdit.value && node?.type === 'panel' && !node.widgets?.length
}, {immediate: true})

// Set while a change saves and moves this page, so a path going missing on the way is not an error.
let moving = false

/** Saves the tree and opens `to`. A renamed `from` keeps the default panel pref pointing at the same panel. */
async function changeTree(roots: DashboardNode[], to: string[], from?: string[]): Promise<void> {
    const def = defaultPath.value
    const back = panelPath.value
    const followed = from && def && from.every((id, i) => def[i] === id)
    moving = true
    // The store shows the change at once, so the page can move before the server answers.
    const saving = data.savePanels(roots)
    if (followed) {
        data.setPref(DEFAULT_PANEL_PREF, [...to, ...def.slice(from.length)])
    }
    await router.replace(['/dashboard', ...to].join('/'))
    try {
        await saving
    }
    catch (e) {
        showError(e, strings.dashboard.saveFailed)
        // The store has put the old tree back; follow it.
        if (followed) {
            data.setPref(DEFAULT_PANEL_PREF, def)
        }
        await router.replace(['/dashboard', ...back].join('/'))
    }
    finally {
        moving = false
    }
}

function rename(name: string): string[] {
    return [...parentPath.value, nameToId(name)]
}

function saveSettings(changes: {name: string, width: number, height: number}): void {
    settingsOpen.value = false
    const path = panelPath.value
    void changeTree(changeNode(data.panels, path, node => ({...node, ...changes})), rename(changes.name), path)
}

function renameGroup({name}: {name: string}): void {
    renameOpen.value = false
    const path = panelPath.value
    void changeTree(changeNode(data.panels, path, node => ({...node, name})), rename(name), path)
}

function addChild({name, type}: {name: string, type: 'panel' | 'group'}): void {
    addOpen.value = false
    const node: DashboardNode = type === 'group'
        ? {type, name, children: []}
        : {type, name, width: DEFAULT_PANEL_WIDTH, height: DEFAULT_PANEL_HEIGHT, widgets: []}
    void changeTree(addNode(data.panels, panelPath.value, node), [...panelPath.value, nameToId(name)])
}

function removeNode(): void {
    void changeTree(changeNode(data.panels, panelPath.value, () => null), parentPath.value)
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
    if (missing && !moving) {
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
                                :name-taken="name => nameTaken(data.panels, parentPath, name, panelPath.at(-1))"
                                @save="saveSettings"
                                @cancel="settingsOpen = false"
                            />
                        </template>
                    </UModal>
                    <ConfirmButton
                        :question="strings.dashboard.removePanel"
                        :action="strings.dashboard.remove"
                        :label="strings.dashboard.remove"
                        variant="ghost"
                        size="sm"
                        data-testid="remove-node"
                        confirm-testid="remove-node-confirm"
                        @confirm="removeNode"
                    />
                </template>
                <template v-if="isAdmin && resolved && !isPanel(resolved.node)">
                    <UModal v-model:open="addOpen" :title="strings.dashboard.addPanelOrGroup">
                        <UButton
                            icon="i-lucide-plus"
                            :label="strings.dashboard.add"
                            variant="ghost"
                            size="sm"
                            data-testid="add-node"
                        />
                        <template #body>
                            <NodeForm
                                choose-type
                                :name-taken="name => nameTaken(data.panels, panelPath, name)"
                                @save="addChild"
                                @cancel="addOpen = false"
                            />
                        </template>
                    </UModal>
                    <template v-if="panelPath.length">
                        <UModal v-model:open="renameOpen" :title="strings.dashboard.renameGroup">
                            <UButton
                                icon="i-lucide-pencil"
                                :label="strings.dashboard.rename"
                                variant="ghost"
                                size="sm"
                                data-testid="rename-group"
                            />
                            <template #body>
                                <NodeForm
                                    :name="resolved.node?.name"
                                    :name-taken="name => nameTaken(data.panels, parentPath, name, panelPath.at(-1))"
                                    @save="renameGroup"
                                    @cancel="renameOpen = false"
                                />
                            </template>
                        </UModal>
                        <ConfirmButton
                            :question="strings.dashboard.removeGroup"
                            :action="strings.dashboard.remove"
                            :label="strings.dashboard.remove"
                            variant="ghost"
                            size="sm"
                            data-testid="remove-node"
                            confirm-testid="remove-node-confirm"
                            @confirm="removeNode"
                        />
                    </template>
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
