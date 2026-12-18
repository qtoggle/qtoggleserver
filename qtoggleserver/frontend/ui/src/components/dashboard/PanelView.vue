<script setup lang="ts">
import {useElementSize, useWindowSize} from '@vueuse/core'
import {computed, nextTick, onBeforeUnmount, provide, ref, useTemplateRef, watch} from 'vue'

import type {DashboardNode, DashboardPanel, DashboardWidget} from '@/api/types'
import {effectsDisabled} from '@/client-settings'
import type {Rect} from '@/dashboard/edit'
import {
    allPanels, changeNode, changeWidget, dragRect, findPlace, fits, newWidgetId, restoreWidget
} from '@/dashboard/edit'
import {
    CELL_SPACING, computeCellSize, DEFAULT_PANEL_HEIGHT, DEFAULT_PANEL_WIDTH, panelFit, panelPadding, REFLOW_MIN_CELL
} from '@/dashboard/layout'
import {reflow, reflowColumns} from '@/dashboard/reflow'
import {useUndoToast} from '@/dashboard/use-undo'
import {useDataStore} from '@/stores/data'
import {strings} from '@/strings'
import {debounce} from '@/utils/debounce'
import {confirm} from '@/utils/use-confirm'
import {useErrorToast} from '@/utils/use-error-toast'

import '@/dashboard/widgets'
import {findWidget, widgetSize} from '@/dashboard/widgets/registry'

import {useDialogHistory} from '@/utils/dialog-history'

import WidgetConfig from './WidgetConfig.vue'
import {CELL_SIZE_KEY} from './round'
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

// The window's shape picks the fit and padding, since the room's own height grows with a panel that scrolls.
const windowSize = useWindowSize()
const shape = computed(() => windowSize.width.value >= windowSize.height.value ? 'landscape' : 'portrait')
const fit = computed(() => {
    const own = panelFit(props.panel, shape.value)
    // Editing always shows the saved layout.
    return props.editing && own === 'reflow' ? 'width' : own
})

const padding = computed(() => panelPadding(props.panel, shape.value))

const reflowed = computed(() => {
    if (fit.value !== 'reflow' || !width.value) {
        return null
    }
    const items = (props.panel.widgets ?? []).map(w => ({...cellRect(w), id: w.id, fixed: !!fixedSize(w)}))
    const target = reflowColumns(width.value * (1 - 2 * padding.value / 100), columns.value, items, REFLOW_MIN_CELL)
    return target < columns.value ? reflow(items, target) : null
})
const gridColumns = computed(() => reflowed.value?.columns ?? columns.value)
const gridRows = computed(() => reflowed.value?.rows ?? rows.value)

const cellSize = computed(() => computeCellSize({
    width: width.value, height: height.value, columns: gridColumns.value, rows: gridRows.value, fit: fit.value,
    padding: padding.value
}))
provide(CELL_SIZE_KEY, cellSize)

// A click moves the pointer less than this, in pixels; more makes it a drag.
const CLICK_SLOP = 4

// How long a released widget takes to slide into its cell, in milliseconds.
const SETTLE_MS = 150

interface Drag {
    id: string
    mode: 'move' | 'resize'
    x: number
    y: number
    start: Rect
    /** The snapped cell the widget would land on. */
    rect: Rect
    ok: boolean
    /** The pointer's pixel offset, limited to the panel; the widget follows it. */
    dx: number
    dy: number
    /** Past the click slop: a plain click has not moved the widget. */
    moved: boolean
    /** Let go: the widget slides to its final cell. */
    released: boolean
}

const drag = ref<Drag | null>(null)
let settleTimer: ReturnType<typeof setTimeout> | undefined

function rectOf(widget: DashboardWidget): Rect {
    if (drag.value?.id === widget.id) {
        return drag.value.rect
    }
    return reflowed.value?.rects.get(widget.id) ?? cellRect(widget)
}

/** The widget's box in em. While it follows the pointer, the pointer's pixel offset is added on top. */
function boxStyle(widget: DashboardWidget): Record<string, string> {
    const d = drag.value?.id === widget.id ? drag.value : null
    const r = d && !d.released ? d.start : rectOf(widget)
    const px = (cells: number, offset: number): string => `calc(${cells}em + ${d?.moved && !d.released ? offset : 0}px)`
    const move = d?.mode === 'move'
    return {
        left: px(r.left + CELL_SPACING, move ? d.dx : 0),
        top: px(r.top + CELL_SPACING, move ? d.dy : 0),
        width: px(r.width - 2 * CELL_SPACING, !move && d ? d.dx : 0),
        height: px(r.height - 2 * CELL_SPACING, !move && d ? d.dy : 0)
    }
}

function begin(event: PointerEvent, widget: DashboardWidget, mode: Drag['mode']): void {
    event.preventDefault()
    const start = rectOf(widget)
    clearTimeout(settleTimer)
    drag.value = {
        id: widget.id, mode, x: event.clientX, y: event.clientY, start, rect: start, ok: true,
        dx: 0, dy: 0, moved: mode === 'resize', released: false
    }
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
    if (drag.value) {
        finish(drag.value, false)
    }
}

function animated(): boolean {
    return !effectsDisabled.value && !matchMedia('(prefers-reduced-motion: reduce)').matches
}

/** Let go of `d`: the widget slides to its cell, or back to where it started when the drop is not valid. */
function finish(d: Drag, valid: boolean): void {
    d.released = true
    if (!valid) {
        d.rect = d.start
    }
    settleTimer = setTimeout(() => {
        if (drag.value === d) {
            drag.value = null
        }
    }, animated() ? SETTLE_MS : 0)
}

function move(event: PointerEvent): void {
    const d = drag.value
    if (!d) {
        return
    }
    const cell = cellSize.value
    const rawX = event.clientX - d.x
    const rawY = event.clientY - d.y
    d.moved ||= Math.hypot(rawX, rawY) >= CLICK_SLOP
    // Moving stays inside the panel; resizing keeps at least one cell.
    const lowX = d.mode === 'move' ? -d.start.left : 1 - d.start.width
    const lowY = d.mode === 'move' ? -d.start.top : 1 - d.start.height
    const highX = columns.value - d.start.left - d.start.width
    const highY = rows.value - d.start.top - d.start.height
    d.dx = Math.max(lowX * cell, Math.min(highX * cell, rawX))
    d.dy = Math.max(lowY * cell, Math.min(highY * cell, rawY))
    const dx = Math.round(rawX / cell)
    const dy = Math.round(rawY / cell)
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
    if (!d) {
        return
    }
    if (d.mode === 'move' && !d.moved && Math.hypot(event.clientX - d.x, event.clientY - d.y) < CLICK_SLOP) {
        drag.value = null
        const widget = props.panel.widgets?.find(w => w.id === d.id)
        if (widget) {
            configure(widget)
        }
        return
    }
    const changed = JSON.stringify(d.rect) !== JSON.stringify(d.start)
    finish(d, d.ok && changed)
    if (!d.ok || !changed) {
        return
    }
    void save(changeWidget(props.panel, d.id, w => d.mode === 'move'
        ? {...w, left: d.rect.left, top: d.rect.top}
        : {...w, width: d.rect.width, height: d.rect.height}))
}

async function remove(widget: DashboardWidget): Promise<void> {
    const d = strings.dashboard
    const name = widget.label || (strings.widgets.names[widget.type] ?? widget.type)
    if (!await confirm({title: d.removeWidgetTitle, name, action: d.removeWidgetAction, danger: true})) {
        return
    }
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
    clearTimeout(settleTimer)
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

/** Adds `widget` at the first free spot. Opens its config, or with `open` false, closes the one open. */
async function place(panel: DashboardPanel, widget: DashboardWidget, open = true): Promise<void> {
    const next = withPlaced(panel, widget)
    const placed = next.widgets!.at(-1)!
    if (open) {
        configure(placed)
    }
    else {
        draft.value = null
    }
    await save(next)
    await nextTick()
    room.value?.querySelector(`[data-widget="${placed.id}"]`)?.scrollIntoView({block: 'nearest'})
}

function add(type: string): void {
    const definition = findWidget(type)
    const size = definition?.size ? {} : definition?.newSize ?? {width: 1, height: 1}
    void place(props.panel, {
        type, id: newWidgetId(data.panels), label: '', left: 0, top: 0, ...size, config: {...definition?.newConfig}
    })
}

function duplicate(): void {
    const source = draft.value!
    saveDraft.cancel()
    const panel = changeWidget(props.panel, source.id, w => ({...w, ...configOf(source)}))
    // The saved widget has the current size; the draft is the fallback, should the widget be gone.
    const current = panel.widgets?.find(w => w.id === source.id) ?? source
    // The copy's config looks just like the source's, so it closes; on phones nothing would seem to happen.
    void place(panel, {...JSON.parse(JSON.stringify(current)) as DashboardWidget, id: newWidgetId(data.panels)}, false)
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
    <!-- Fitting the height or both, the room keeps to the screen, as the grid is sized from it. Otherwise it grows
         with the grid, so the page scrolls down. Fitting the height scrolls sideways inside the room. -->
    <div
        ref="room"
        class="flex justify-center-safe"
        :class="{
            'min-h-0 items-center-safe': fit === 'both',
            'min-h-0 items-center-safe overflow-x-auto overflow-y-hidden': fit === 'height'
        }"
        :data-fit="fit"
        data-testid="panel-room"
    >
        <!-- Everything inside is sized in em, one em being a cell, as in the old UI. The filter keeps Chrome from
             running color fades on the GPU, which can flash a fade's first frame again at its end (as in QUI). -->
        <div
            v-if="cellSize > 0"
            class="relative shrink-0 [filter:blur(0)]"
            :class="[editing ? 'edit-grid rounded-sm ring-1 ring-default' : '',
                     drag?.moved && !drag.released ? (drag.mode === 'move' ? 'grabbing' : 'resizing') : '']"
            :style="{fontSize: `${cellSize}px`, width: `${gridColumns}em`, height: `${gridRows}em`}"
            data-testid="panel-grid"
            :data-cell-size="cellSize"
        >
            <!-- Where the dragged widget lands: tinted by whether the spot is free. -->
            <div
                v-if="drag?.moved && !drag.released"
                class="outline-cell pointer-events-none absolute z-30 rounded-lg border-2 border-dashed"
                :class="drag.ok ? 'border-primary bg-primary/10' : 'border-error bg-error/10'"
                :style="{
                    left: `${drag.rect.left + CELL_SPACING}em`,
                    top: `${drag.rect.top + CELL_SPACING}em`,
                    width: `${drag.rect.width - 2 * CELL_SPACING}em`,
                    height: `${drag.rect.height - 2 * CELL_SPACING}em`
                }"
                data-testid="drop-outline"
                :data-ok="drag.ok"
            />
            <div
                v-for="widget in panel.widgets ?? []"
                :key="widget.id"
                class="cell absolute rounded-lg"
                :class="drag?.id === widget.id
                    ? ['z-20', drag.moved && !drag.released ? 'lifted' : '',
                       drag.moved && !drag.released && drag.mode === 'move' ? 'lifted-move' : '']
                    : ''"
                :style="boxStyle(widget)"
                :data-widget="widget.id"
            >
                <WidgetHost :widget="draft?.id === widget.id ? draft : widget" />
                <!-- In edit mode a layer over the widget takes all input: drag to move, the corner grip to resize. -->
                <div
                    v-if="editing"
                    class="group absolute inset-0 z-10 cursor-move touch-none rounded-[0.08em] bg-primary/5 ring-2
                        transition-colors hover:bg-primary/10"
                    :class="draft?.id === widget.id ? 'ring-primary' : 'ring-transparent hover:ring-primary/50'"
                    data-testid="widget-edit"
                    @pointerdown="begin($event, widget, 'move')"
                >
                    <!-- The hit area is bigger than the grip, which suits touch. -->
                    <div
                        v-if="!fixedSize(widget)"
                        class="resize-hit absolute right-0 bottom-0 flex touch-none items-end justify-end p-2"
                        :aria-label="strings.dashboard.resize"
                        data-testid="widget-resize"
                        @pointerdown.stop="begin($event, widget, 'resize')"
                    >
                        <span
                            class="flex size-6 items-center justify-center rounded-md bg-primary/10 text-primary"
                        >
                            <UIcon name="i-bi-arrows-angle-expand" class="size-4" />
                        </span>
                    </div>
                    <span
                        v-if="drag?.id === widget.id && drag.mode === 'resize' && !drag.released"
                        class="pointer-events-none absolute right-11 bottom-2 rounded-md bg-primary px-1.5 py-0.5
                            text-xs font-medium text-inverted tabular-nums"
                        data-testid="resize-badge"
                    >
                        {{ drag.rect.width }} × {{ drag.rect.height }}
                    </span>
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
                    @remove="void remove(draft)"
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

.cell,
.outline-cell {
    transition: left 150ms ease-out, top 150ms ease-out, width 150ms ease-out, height 150ms ease-out,
        scale 150ms ease-out, box-shadow 150ms ease-out, opacity 150ms ease-out;
}

/* The dragged widget follows the pointer at once; only its lift animates. */
.cell.lifted {
    transition: scale 150ms ease-out, box-shadow 150ms ease-out, opacity 150ms ease-out;
    box-shadow: 0 12px 28px -6px rgb(0 0 0 / 35%);
    opacity: 0.92;
}

.cell.lifted-move {
    scale: 1.02;
}

.grabbing,
.grabbing * {
    cursor: grabbing !important;
}

.resizing,
.resizing * {
    cursor: nwse-resize !important;
}

/* Big enough for a finger, but never covering the middle of a small widget, where a click opens the config. */
.resize-hit {
    width: min(2.75rem, 45%);
    height: min(2.75rem, 45%);
    cursor: nwse-resize;
}

@media (prefers-reduced-motion: reduce) {
    .cell,
    .cell.lifted,
    .outline-cell {
        transition: none;
    }
}
</style>
