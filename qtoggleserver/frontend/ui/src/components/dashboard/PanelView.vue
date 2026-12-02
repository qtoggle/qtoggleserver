<script setup lang="ts">
import {useElementSize} from '@vueuse/core'
import {computed, onBeforeUnmount, ref, useTemplateRef} from 'vue'

import {APIError} from '@/api/errors'
import type {DashboardPanel, DashboardWidget} from '@/api/types'
import {isSmallScreen, mobileScreenMode} from '@/client-settings'
import type {Rect} from '@/dashboard/edit'
import {changeNode, changeWidget, dragRect, fits} from '@/dashboard/edit'
import {CELL_SPACING, computeCellSize, DEFAULT_PANEL_HEIGHT, DEFAULT_PANEL_WIDTH} from '@/dashboard/layout'
import {useDataStore} from '@/stores/data'
import {strings} from '@/strings'

import '@/dashboard/widgets'
import {findWidget} from '@/dashboard/widgets/registry'

import WidgetHost from './WidgetHost.vue'

const props = defineProps<{panel: DashboardPanel, path: string[], editing?: boolean}>()

const data = useDataStore()
const toast = useToast()
const room = useTemplateRef<HTMLElement>('room')
const {width, height} = useElementSize(room)

const columns = computed(() => props.panel.width ?? DEFAULT_PANEL_WIDTH)
const rows = computed(() => props.panel.height ?? DEFAULT_PANEL_HEIGHT)
// Fixed-size widgets, such as RadioButtons, get their size from the type, not from the stored one.
function fixedSize(widget: DashboardWidget): {width: number, height: number} | undefined {
    return findWidget(widget.type)?.size?.(widget)
}
function sizeOf(widget: DashboardWidget): {width: number, height: number} {
    return fixedSize(widget) ?? {width: widget.width ?? 1, height: widget.height ?? 1}
}

const cellSize = computed(() => {
    // Read so a changed setting recomputes the size.
    void mobileScreenMode.value
    return computeCellSize({
        width: width.value, height: height.value, columns: columns.value, rows: rows.value,
        smallScreen: isSmallScreen()
    })
})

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
    if (drag.value?.id === widget.id) {
        return drag.value.rect
    }
    return {left: widget.left, top: widget.top, ...sizeOf(widget)}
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
    try {
        await data.savePanels(changeNode(data.panels, props.path, () => panel))
    }
    catch (e) {
        const message = e instanceof APIError ? e.pretty : String(e)
        toast.add({title: strings.dashboard.saveFailed, description: message, color: 'error'})
    }
}

function end(): void {
    stopListening()
    const d = drag.value
    drag.value = null
    if (!d || !d.ok || JSON.stringify(d.rect) === JSON.stringify(d.start)) {
        return
    }
    void save(changeWidget(props.panel, d.id, w => d.mode === 'move'
        ? {...w, left: d.rect.left, top: d.rect.top}
        : {...w, width: d.rect.width, height: d.rect.height}))
}

onBeforeUnmount(stopListening)

function remove(widget: DashboardWidget): void {
    void save(changeWidget(props.panel, widget.id, () => null))
}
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
                <WidgetHost :widget="widget" />
                <!-- In edit mode a layer over the widget takes all input: drag to move, the corner grip to resize. -->
                <div
                    v-if="editing"
                    class="absolute inset-0 z-10 cursor-move touch-none rounded-[0.08em] ring-2"
                    :class="drag?.id === widget.id && !drag.ok ? 'bg-error/10 ring-error' : 'ring-primary/50'"
                    data-testid="widget-edit"
                    @pointerdown="begin($event, widget, 'move')"
                >
                    <UPopover>
                        <UButton
                            icon="i-lucide-trash-2"
                            color="error"
                            variant="soft"
                            size="xs"
                            class="absolute top-1 right-1"
                            :aria-label="strings.dashboard.remove"
                            data-testid="widget-remove"
                            @pointerdown.stop
                        />
                        <template #content>
                            <div class="flex items-center gap-2 p-2 text-sm">
                                {{ strings.dashboard.removeWidget }}
                                <UButton
                                    color="error"
                                    size="xs"
                                    :label="strings.dashboard.remove"
                                    data-testid="widget-remove-confirm"
                                    @click="remove(widget)"
                                />
                            </div>
                        </template>
                    </UPopover>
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
