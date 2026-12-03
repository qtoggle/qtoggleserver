<script setup lang="ts">
import {useElementSize} from '@vueuse/core'
import {computed, nextTick, onBeforeUnmount, ref, useTemplateRef, watch} from 'vue'

import type {DashboardNode, DashboardPanel, DashboardWidget} from '@/api/types'
import {isSmallScreen, mobileScreenMode} from '@/client-settings'
import type {Rect} from '@/dashboard/edit'
import {
    allPanels, changeNode, changeWidget, dragRect, findPlace, fits, newWidgetId, restoreWidget
} from '@/dashboard/edit'
import {CELL_SPACING, computeCellSize, DEFAULT_PANEL_HEIGHT, DEFAULT_PANEL_WIDTH} from '@/dashboard/layout'
import {useUndoToast} from '@/dashboard/use-undo'
import {useDataStore} from '@/stores/data'
import {strings} from '@/strings'
import {debounce} from '@/utils/debounce'
import {useErrorToast} from '@/utils/use-error-toast'

import '@/dashboard/widgets'
import {findWidget, widgetSize} from '@/dashboard/widgets/registry'

import {useDialogHistory} from '@/utils/dialog-history'

import WidgetConfig from './WidgetConfig.vue'
import WidgetHost from './WidgetHost.vue'

const props = defineProps<{panel: DashboardPanel, path: string[], editing?: boolean}>()

const data = useDataStore()
const showError = useErrorToast()
const offerUndo = useUndoToast()
const room = useTemplateRef<HTMLElement>('room')
const {width, height} = useElementSize(room)

const columns = computed(() => props.panel.width ?? DEFAULT_PANEL_WIDTH)
const rows = computed(() => props.panel.height ?? DEFAULT_PANEL_HEIGHT)
// Fixed-size widgets, such as RadioButtons, can't be resized.
function fixedSize(widget: DashboardWidget): {width: number, height: number} | undefined {
    return findWidget(widget.type)?.size?.(widget)
}

const cellSize = computed(() => {
    // Read so a changed setting recomputes the size.
    void mobileScreenMode.value
    return computeCellSize({
        width: width.value, height: height.value, columns: columns.value, rows: rows.value,
        smallScreen: isSmallScreen()
    })
})

// A click moves the pointer less than this, in pixels; more makes it a drag.
const CLICK_SLOP = 4

interface Drag {
    id: string
    mode: 'move' | 'resize'
    x: number
    y: number
    start: Rect
    rect: Rect
    ok: boolean
}

const drag = ref<Drag | null>(null)

function rectOf(widget: DashboardWidget): Rect {
    return drag.value?.id === widget.id ? drag.value.rect : cellRect(widget)
}

function begin(event: PointerEvent, widget: DashboardWidget, mode: Drag['mode']): void {
    event.preventDefault()
    const start = rectOf(widget)
    drag.value = {id: widget.id, mode, x: event.clientX, y: event.clientY, start, rect: start, ok: true}
    // Listen on the window, so moves and the release still arrive outside the grid. Pointer capture got lost when
    // the dashboard re-rendered during a drag.
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', end)
    window.addEventListener('pointercancel', cancel)
}

function stopListening(): void {
    window.removeEventListener('pointermove', move)
    window.removeEventListener('pointerup', end)
    window.removeEventListener('pointercancel', cancel)
}

function cancel(): void {
    stopListening()
    drag.value = null
}

function move(event: PointerEvent): void {
    const d = drag.value
    if (!d) {
        return
    }
    const dx = Math.round((event.clientX - d.x) / cellSize.value)
    const dy = Math.round((event.clientY - d.y) / cellSize.value)
    d.rect = dragRect(d.start, dx, dy, d.mode, columns.value, rows.value)
    const others = (props.panel.widgets ?? []).filter(w => w.id !== d.id).map(rectOf)
    d.ok = fits(d.rect, columns.value, rows.value, others)
}

async function save(panel: DashboardPanel): Promise<void> {
    await saveTree(changeNode(data.panels, props.path, () => panel))
}

async function saveTree(roots: DashboardNode[]): Promise<void> {
    try {
        await data.savePanels(roots)
    }
    catch (e) {
        showError(e, strings.dashboard.saveFailed)
    }
}

function end(event: PointerEvent): void {
    stopListening()
    const d = drag.value
    drag.value = null
    if (!d) {
        return
    }
    if (d.mode === 'move' && Math.hypot(event.clientX - d.x, event.clientY - d.y) < CLICK_SLOP) {
        const widget = props.panel.widgets?.find(w => w.id === d.id)
        if (widget) {
            configure(widget)
        }
        return
    }
    if (!d.ok || JSON.stringify(d.rect) === JSON.stringify(d.start)) {
        return
    }
    void save(changeWidget(props.panel, d.id, w => d.mode === 'move'
        ? {...w, left: d.rect.left, top: d.rect.top}
        : {...w, width: d.rect.width, height: d.rect.height}))
}

function remove(widget: DashboardWidget): void {
    const widgets = props.panel.widgets ?? []
    const saved = widgets.find(w => w.id === widget.id)
    if (!saved) {
        return
    }
    // Unsaved config changes go with it, so Undo brings back what the user last saw.
    const unsaved = draft.value?.id === widget.id ? configOf(draft.value) : {}
    const removed = {...JSON.parse(JSON.stringify(saved)) as DashboardWidget, ...unsaved}
    const index = widgets.indexOf(saved)
    const path = [...props.path]
    if (draft.value?.id === widget.id) {
        draft.value = null
        saveDraft.cancel()
    }
    void save(changeWidget(props.panel, widget.id, () => null))
    offerUndo(strings.dashboard.widgetRemoved, roots => restoreWidget(roots, path, removed, index, widgetSize))
}

type Draft = DashboardWidget & {config: Record<string, unknown>}

// The widget being configured: a copy the form changes, saved shortly after each change.
const draft = ref<Draft | null>(null)
const saveDraft = debounce(() => {
    const d = draft.value
    if (!d) {
        return
    }
    const panel = changeWidget(props.panel, d.id, w => ({...w, ...configOf(d)}))
    // Fixed-size widgets, such as RadioButtons, size themselves from their config. One that grew over others moves.
    const widget = panel.widgets?.find(w => w.id === d.id)
    const others = panel.widgets?.filter(w => w.id !== d.id).map(cellRect) ?? []
    const stays = !widget || !fixedSize(widget) ||
        fits(cellRect(widget), panel.width ?? DEFAULT_PANEL_WIDTH, panel.height ?? DEFAULT_PANEL_HEIGHT, others)
    void save(stays ? panel : withPlaced(panel, widget))
}, 500)
watch(draft, (_, old) => {
    // Only changes to the same widget; opening one is not a change.
    if (old && draft.value?.id === old.id) {
        saveDraft.call()
    }
}, {deep: true})

/** The fields the config form changes, copied; position and size stay as they are now. */
function configOf(widget: Draft): Partial<DashboardWidget> {
    const {label, requestTimeout, config} = JSON.parse(JSON.stringify(widget)) as Draft
    return requestTimeout === undefined ? {label, config} : {label, requestTimeout, config}
}

function configure(widget: DashboardWidget): void {
    closeConfig()
    const copy = JSON.parse(JSON.stringify(widget)) as DashboardWidget
    draft.value = {...copy, config: copy.config ?? {}}
}

function closeConfig(): void {
    saveDraft.flush()
    draft.value = null
}

// Another client changed the dashboard: our unsent changes are not wanted, as they would overwrite theirs.
watch(() => data.externalDashboardChanges, () => {
    saveDraft.cancel()
    draft.value = null
})
watch(() => props.editing, closeConfig)
const stopFlush = data.onFlush(() => saveDraft.flush())
onBeforeUnmount(() => {
    stopListening()
    closeConfig()
    stopFlush()
})

const configOpen = computed({
    get: () => draft.value != null,
    set: (open) => {
        if (!open) {
            closeConfig()
        }
    }
})
useDialogHistory(() => configOpen.value, closeConfig)

function cellRect(widget: DashboardWidget): Rect {
    return {left: widget.left, top: widget.top, ...widgetSize(widget)}
}

/** The panel with `widget`, new or already there, at the first free spot, whatever its position. Grows if needed. */
function withPlaced(panel: DashboardPanel, widget: DashboardWidget): DashboardPanel {
    const others = (panel.widgets ?? []).filter(w => w.id !== widget.id)
    const spot = findPlace(widgetSize(widget), panel.width ?? DEFAULT_PANEL_WIDTH,
        panel.height ?? DEFAULT_PANEL_HEIGHT, others.map(cellRect))
    const placed = {...widget, left: spot.left, top: spot.top}
    const widgets = panel.widgets?.some(w => w.id === widget.id)
        ? panel.widgets.map(w => w.id === widget.id ? placed : w)
        : [...others, placed]
    return {...panel, width: spot.columns, height: spot.rows, widgets}
}

/** Adds `widget` at the first free spot, then opens its config. */
async function place(panel: DashboardPanel, widget: DashboardWidget): Promise<void> {
    const next = withPlaced(panel, widget)
    const placed = next.widgets!.at(-1)!
    configure(placed)
    await save(next)
    await nextTick()
    room.value?.querySelector(`[data-widget="${placed.id}"]`)?.scrollIntoView({block: 'nearest'})
}

function add(type: string): void {
    const definition = findWidget(type)
    const size = definition?.size ? {} : definition?.newSize ?? {width: 1, height: 1}
    void place(props.panel, {type, id: newWidgetId(data.panels), label: '', left: 0, top: 0, ...size, config: {}})
}

function duplicate(): void {
    const source = draft.value!
    saveDraft.cancel()
    const panel = changeWidget(props.panel, source.id, w => ({...w, ...configOf(source)}))
    // The saved widget has the current size; the draft is the fallback, should the widget be gone.
    const current = panel.widgets?.find(w => w.id === source.id) ?? source
    void place(panel, {...JSON.parse(JSON.stringify(current)) as DashboardWidget, id: newWidgetId(data.panels)})
}

// Other panels, by their names along the path, as the old UI's panel picker showed them.
const moveTargets = computed(() => allPanels(data.panels)
    .filter(p => p.path.join('/') !== props.path.join('/'))
    .map(p => ({value: p.path.join('/'), label: p.names.join(' ▸ ')}))
    .sort((a, b) => a.label.localeCompare(b.label)))

/** Moves the configured widget to the first free spot of another panel, keeping its id. */
function moveTo(target: string): void {
    const source = draft.value!
    saveDraft.cancel()
    draft.value = null
    const widget = {...props.panel.widgets?.find(w => w.id === source.id) ?? source, ...configOf(source)}
    const roots = changeNode(data.panels, props.path, () => changeWidget(props.panel, source.id, () => null))
    void saveTree(changeNode(roots, target.split('/'), p => p.type === 'panel' ? withPlaced(p, widget) : p))
}

defineExpose({add})
</script>

<template>
    <div ref="room" class="flex h-full min-h-0 justify-center" data-testid="panel-room">
        <!-- Everything inside is sized in em, one em being a cell, as in the old UI. -->
        <div
            v-if="cellSize > 0"
            class="relative shrink-0"
            :class="editing ? 'edit-grid rounded-sm ring-1 ring-default' : ''"
            :style="{fontSize: `${cellSize}px`, width: `${columns}em`, height: `${rows}em`}"
            data-testid="panel-grid"
            :data-cell-size="cellSize"
        >
            <div
                v-for="widget in panel.widgets ?? []"
                :key="widget.id"
                class="absolute"
                :class="drag?.id === widget.id ? 'z-20' : ''"
                :style="{
                    left: `${rectOf(widget).left + CELL_SPACING}em`,
                    top: `${rectOf(widget).top + CELL_SPACING}em`,
                    width: `${rectOf(widget).width - 2 * CELL_SPACING}em`,
                    height: `${rectOf(widget).height - 2 * CELL_SPACING}em`
                }"
                :data-widget="widget.id"
            >
                <WidgetHost :widget="draft?.id === widget.id ? draft : widget" />
                <!-- In edit mode a layer over the widget takes all input: drag to move, the corner grip to resize. -->
                <div
                    v-if="editing"
                    class="absolute inset-0 z-10 cursor-move touch-none rounded-[0.08em] ring-2"
                    :class="drag?.id === widget.id && !drag.ok ? 'bg-error/10 ring-error'
                        : draft?.id === widget.id ? 'ring-primary' : 'ring-primary/50'"
                    data-testid="widget-edit"
                    @pointerdown="begin($event, widget, 'move')"
                >
                    <UButton
                        icon="i-lucide-trash-2"
                        color="error"
                        variant="soft"
                        size="xs"
                        class="absolute top-1 right-1"
                        :aria-label="strings.dashboard.remove"
                        data-testid="widget-remove"
                        @pointerdown.stop
                        @click="remove(widget)"
                    />
                    <div
                        v-if="!fixedSize(widget)"
                        class="absolute right-0 bottom-0 size-5 cursor-se-resize touch-none rounded-tl-md bg-primary/60"
                        :aria-label="strings.dashboard.resize"
                        data-testid="widget-resize"
                        @pointerdown.stop="begin($event, widget, 'resize')"
                    />
                </div>
            </div>
        </div>
        <!-- Not modal, so the widget stays in view while its config changes. -->
        <USlideover
            v-model:open="configOpen"
            :title="draft ? strings.widgets.names[draft.type] ?? draft.type : ''"
            :modal="false"
            :overlay="false"
        >
            <template #body>
                <WidgetConfig
                    v-if="draft"
                    :key="draft.id"
                    v-model="draft"
                    :move-targets="moveTargets"
                    @done="closeConfig"
                    @duplicate="duplicate"
                    @move="moveTo"
                    @remove="remove(draft)"
                />
            </template>
        </USlideover>
    </div>
</template>

<style scoped>
/* Cell lines, so widgets can be lined up while editing. */
.edit-grid {
    background-image:
        linear-gradient(to right, var(--ui-border) 1px, transparent 1px),
        linear-gradient(to bottom, var(--ui-border) 1px, transparent 1px);
    background-size: 1em 1em;
}
</style>
