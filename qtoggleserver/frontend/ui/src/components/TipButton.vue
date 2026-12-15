<script setup lang="ts">
import {onBeforeUnmount, ref} from 'vue'

defineOptions({inheritAttrs: false})

const props = defineProps<{
    /** Says what the button does. Shown on hover, or on touch and hold, since touch screens have no hover. */
    tip?: string
}>()

const HOLD_MS = 500
const SHOW_MS = 1500
// A finger that moves this far is scrolling, not holding.
const MOVE_PX = 10

const open = ref(false)
let holdTimer: ReturnType<typeof setTimeout> | undefined
let hideTimer: ReturnType<typeof setTimeout> | undefined
let start: {x: number, y: number} | null = null
// Set once a hold showed the tip, so lifting the finger doesn't also press the button.
let held = false
let touching = false

function clearTimers(): void {
    clearTimeout(holdTimer)
    clearTimeout(hideTimer)
}

function onPointerOver(event: PointerEvent): void {
    touching = event.pointerType === 'touch'
}

function onPointerDown(event: PointerEvent): void {
    touching = event.pointerType === 'touch'
    // A hold that ended without a click must not swallow the next one.
    held = false
    if (!touching || !props.tip) {
        return
    }
    clearTimers()
    start = {x: event.clientX, y: event.clientY}
    holdTimer = setTimeout(() => {
        held = true
        open.value = true
    }, HOLD_MS)
}

function onPointerMove(event: PointerEvent): void {
    if (start && Math.hypot(event.clientX - start.x, event.clientY - start.y) > MOVE_PX) {
        clearTimeout(holdTimer)
        start = null
    }
}

function onPointerEnd(): void {
    clearTimeout(holdTimer)
    start = null
    if (held) {
        hideTimer = setTimeout(() => (open.value = false), SHOW_MS)
    }
}

function onClick(event: MouseEvent): void {
    if (held) {
        held = false
        event.preventDefault()
        event.stopImmediatePropagation()
    }
}

// A held link would otherwise open the phone's own menu, or its link preview.
function onContextMenu(event: MouseEvent): void {
    if (touching && props.tip) {
        event.preventDefault()
    }
}

function setOpen(value: boolean): void {
    // Touch opens the tip only by holding; the tooltip itself ignores touch.
    if (!value || !touching) {
        clearTimeout(hideTimer)
        open.value = value
    }
}

onBeforeUnmount(clearTimers)
</script>

<template>
    <!-- No wrapper element, so button groups still see the button as their own child. The capture listeners run
         before the button's own, so a hold's click is stopped before the button or its link sees it. -->
    <UTooltip
        :text="tip"
        :open="open"
        :disabled="!tip"
        @update:open="setOpen"
    >
        <UButton
            v-bind="$attrs"
            :class="tip && 'select-none [-webkit-touch-callout:none]'"
            @pointerover.capture="onPointerOver"
            @pointerdown.capture="onPointerDown"
            @pointermove.capture="onPointerMove"
            @pointerup.capture="onPointerEnd"
            @pointercancel.capture="onPointerEnd"
            @click.capture="onClick"
            @contextmenu.capture="onContextMenu"
        >
            <template v-if="$slots.default" #default>
                <slot />
            </template>
        </UButton>
    </UTooltip>
</template>
