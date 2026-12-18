<script setup lang="ts">
import {computed, type Ref, ref, useTemplateRef, watch} from 'vue'
import {useRoute, useRouter} from 'vue-router'

import {AccessLevel} from '@/api/access'
import type {DashboardNode, DashboardPanel} from '@/api/types'
import GroupList from '@/components/dashboard/GroupList.vue'
import NodeForm from '@/components/dashboard/NodeForm.vue'
import type {PanelChanges} from '@/components/dashboard/PanelSettings.vue'
import PanelSettings from '@/components/dashboard/PanelSettings.vue'
import PanelView from '@/components/dashboard/PanelView.vue'
import WidgetPicker from '@/components/dashboard/WidgetPicker.vue'
import {addNode, changeNode, locateNode, nameTaken, panelCount, restoreNode} from '@/dashboard/edit'
import {NEW_PANEL_HEIGHT, NEW_PANEL_WIDTH} from '@/dashboard/layout'
import {DEFAULT_PANEL_PREF, defaultPanelPath, isPanel, nameToId, pathOf, resolvePath} from '@/dashboard/tree'
import {useUndoToast} from '@/dashboard/use-undo'
import {useDataStore} from '@/stores/data'
import {useSessionStore} from '@/stores/session'
import {strings} from '@/strings'
import {formatText} from '@/utils/format'
import {type PageAction, usePageActions} from '@/utils/page-actions'
import {usePageCrumbs} from '@/utils/page-crumbs'
import {confirm} from '@/utils/use-confirm'
import {useErrorToast} from '@/utils/use-error-toast'
import {useDialogHistory} from '@/utils/dialog-history'

const data = useDataStore()
const route = useRoute()
const router = useRouter()
const toast = useToast()
const showError = useErrorToast()
const session = useSessionStore()
const offerUndo = useUndoToast()

const ids = computed(() => {
    const param = route.params.path
    return Array.isArray(param) ? param : param ? [param] : []
})
const resolved = computed(() => resolvePath(data.panels, ids.value))
const panelPath = computed(() => pathOf(resolved.value?.trail ?? []))

usePageCrumbs(() => [
    {label: strings.sections.dashboard, icon: 'i-bi-grid-1x2', to: '/dashboard'},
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

// Going deeper zooms in, going back zooms out. A rename stays at the same depth and gets no effect.
const depthTransition = ref('')
watch(() => panelPath.value.join('/'), (path, old) => {
    const depth = path ? path.split('/').length : 0
    const oldDepth = old ? old.split('/').length : 0
    depthTransition.value = depth > oldDepth ? 'dash-in' : depth < oldDepth ? 'dash-out' : ''
})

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

function saveSettings({makeDefault, fit, padding, ...changes}: PanelChanges): void {
    settingsOpen.value = false
    const path = panelPath.value
    const wasDefault = isDefault.value
    const change = (node: DashboardNode): DashboardNode => {
        const changed = {...node, ...changes, fit, padding}
        if (!fit) {
            delete changed.fit
        }
        if (!padding) {
            delete changed.padding
        }
        return changed
    }
    void changeTree(changeNode(data.panels, path, change), rename(changes.name), path)
    // After the rename has moved the pref along, so that the new path is what is left.
    if (makeDefault) {
        data.setPref(DEFAULT_PANEL_PREF, rename(changes.name))
    }
    else if (wasDefault) {
        data.removePref(DEFAULT_PANEL_PREF)
    }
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
        : {type, name, width: NEW_PANEL_WIDTH, height: NEW_PANEL_HEIGHT, widgets: []}
    void changeTree(addNode(data.panels, panelPath.value, node), [...panelPath.value, nameToId(name)])
}

/** Every removal asks first, and a group with panels wants its name typed. Panels and empty groups can be undone. */
async function removeNode(): Promise<void> {
    const path = panelPath.value
    const parent = parentPath.value
    const located = locateNode(data.panels, path)
    if (!located) {
        return
    }
    const {node, index} = located
    const count = panelCount(node)
    const d = strings.dashboard
    if (node.type === 'group' && count) {
        const asked = await confirm({
            title: d.removeGroupTitle, name: node.name, action: d.removeGroupAction, danger: true,
            description: count === 1 ? d.removeGroupTextOne : formatText(d.removeGroupText, {count}),
            typeName: node.name
        })
        if (asked) {
            void changeTree(changeNode(data.panels, path, () => null), parent)
        }
        return
    }
    const asked = await confirm(node.type === 'panel'
        ? {title: d.removePanelTitle, name: node.name, action: d.removePanelAction, danger: true}
        : {title: d.removeGroupTitle, name: node.name, action: d.removeGroupAction, danger: true})
    if (!asked) {
        return
    }

    const removed = JSON.parse(JSON.stringify(node)) as DashboardNode
    const route = (ids: string[]): string => router.resolve(['/dashboard', ...ids].join('/')).path
    // Where the removal sends the user: the parent, or the default panel when the parent is the dashboard's top.
    const rest = changeNode(data.panels, path, () => null)
    const landing = [route(parent), route(defaultPanelPath(rest, data.getPref(DEFAULT_PANEL_PREF)) ?? [])]
    const done = changeTree(rest, parent)
    offerUndo(node.type === 'group' ? strings.dashboard.groupRemoved : strings.dashboard.panelRemoved,
        roots => restoreNode(roots, parent, removed, index),
        async () => {
            await done
            // Back to it, unless the user has gone somewhere else meanwhile.
            if (landing.includes(router.currentRoute.value.path)) {
                await router.replace(route(path))
            }
        })
}

function setDefault(): void {
    data.setPref(DEFAULT_PANEL_PREF, panelPath.value)
}

const t = strings.dashboard
// Edit or Done comes first, so it is the one button small screens keep.
usePageActions(() => {
    const node = resolved.value?.node ?? null
    const group = isAdmin.value && resolved.value && !isPanel(node)
    const open = (dialog: Ref<boolean>) => () => {
        dialog.value = true
    }
    const actions: PageAction[] = []
    if (canEdit.value) {
        const toggle = editing.value
            ? {label: t.done, icon: 'i-bi-check', button: 'primary' as const}
            : {label: t.edit, icon: 'i-bi-pencil', button: 'neutral' as const}
        actions.push({...toggle, clearIcon: true, testid: 'edit-toggle', onSelect: toggleEditing})
    }
    if (editing.value) {
        actions.push(
            {label: t.addWidget, icon: 'i-bi-plus', button: 'neutral', clearIcon: true, testid: 'add-widget',
                onSelect: open(pickerOpen)},
            {label: t.panelSettings, icon: 'i-bi-sliders2', button: 'neutral',
                testid: 'panel-settings-open', onSelect: open(settingsOpen)}
        )
    }
    if (isPanel(node)) {
        actions.push(isDefault.value
            ? {label: t.isDefault, icon: 'i-bi-star-fill', disabled: true, testid: 'set-default'}
            : {label: t.setDefault, icon: 'i-bi-star', testid: 'set-default', onSelect: setDefault})
    }
    if (group) {
        actions.push({
            label: t.add, icon: 'i-bi-plus', button: 'primary', clearIcon: true, testid: 'add-node',
            onSelect: open(addOpen)
        })
    }
    if (group && panelPath.value.length) {
        actions.push({label: t.rename, icon: 'i-bi-pencil', testid: 'rename-group', onSelect: open(renameOpen)})
    }
    if (editing.value || (group && panelPath.value.length)) {
        actions.push({label: t.remove, icon: 'i-bi-trash', danger: true, testid: 'remove-node', onSelect: () => {
            void removeNode()
        }})
    }
    return actions
})

function toggleEditing(): void {
    editing.value = !editing.value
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
    <div class="flex min-h-full shrink-0 flex-col">
        <UModal v-model:open="pickerOpen" :title="strings.dashboard.pickWidget" @after:leave="addPicked">
            <template #body>
                <WidgetPicker @pick="pickWidget" />
            </template>
        </UModal>
        <UModal v-model:open="settingsOpen" :title="strings.dashboard.panelSettings">
            <template #body>
                <PanelSettings
                    :panel="resolved!.node as DashboardPanel"
                    :is-default="isDefault"
                    :name-taken="name => nameTaken(data.panels, parentPath, name, panelPath.at(-1))"
                    @save="saveSettings"
                    @cancel="settingsOpen = false"
                />
            </template>
        </UModal>
        <UModal v-model:open="addOpen" :title="strings.dashboard.addPanelOrGroup">
            <template #body>
                <NodeForm
                    choose-type
                    :name-taken="name => nameTaken(data.panels, panelPath, name)"
                    @save="addChild"
                    @cancel="addOpen = false"
                />
            </template>
        </UModal>
        <UModal v-model:open="renameOpen" :title="strings.dashboard.renameGroup">
            <template #body>
                <NodeForm
                    :name="resolved?.node?.name"
                    :name-taken="name => nameTaken(data.panels, parentPath, name, panelPath.at(-1))"
                    @save="renameGroup"
                    @cancel="renameOpen = false"
                />
            </template>
        </UModal>
        <Transition v-if="data.loaded && resolved" :name="depthTransition" :css="Boolean(depthTransition)">
            <PanelView
                v-if="isPanel(resolved.node)"
                ref="panelView"
                :key="panelPath.join('/')"
                :panel="resolved.node"
                :path="panelPath"
                :editing="editing"
                class="grow basis-0"
            />
            <!-- Keyed by path, so the search starts empty in each group. -->
            <GroupList
                v-else
                :key="panelPath.join('/')"
                :nodes="resolved.node?.children ?? data.panels"
                :path="panelPath"
            />
        </Transition>
    </div>
</template>
