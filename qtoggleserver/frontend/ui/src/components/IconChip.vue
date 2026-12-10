<script setup lang="ts">
import {getIcon} from '@iconify/vue'
import {computed} from 'vue'

export type ChipColor = 'yellow' | 'blue' | 'cyan' | 'magenta' | 'gray'

const props = defineProps<{icon: string, color: ChipColor, tooltip: string}>()

// A plain SVG path skips the two components `UIcon` costs, and `v-html` parsing, which add up in long lists.
const svg = computed(() => {
    const icon = getIcon(props.icon.replace(/^i-/, ''))
    const path = icon?.body.match(/^<path fill="currentColor" d="([^"]+)"\/>$/)
    return icon && path ? {viewBox: `${icon.left} ${icon.top} ${icon.width} ${icon.height}`, d: path[1]} : null
})

// Full class names, so Tailwind can see them. The tint is the palette color; the glyph is its text-safe version.
const COLORS: Record<ChipColor, string> = {
    yellow: 'bg-(--qt-yellow)/15 text-(--qt-yellow-strong) dark:bg-(--qt-yellow)/20',
    blue: 'bg-(--qt-blue)/15 text-(--qt-blue-strong) dark:bg-(--qt-blue)/20',
    cyan: 'bg-(--qt-cyan)/15 text-(--qt-cyan-strong) dark:bg-(--qt-cyan)/20',
    magenta: 'bg-(--qt-magenta)/15 text-(--qt-magenta-strong) dark:bg-(--qt-magenta)/20',
    gray: 'bg-(--qt-gray)/15 text-(--qt-gray-strong) dark:bg-(--qt-gray)/20'
}
</script>

<!-- A native title, not `UTooltip`: lists show hundreds of chips, and each tooltip costs several components. -->
<template>
    <span
        class="inline-flex shrink-0 items-center justify-center"
        :class="[COLORS[color], 'size-5 rounded']"
        role="img"
        :title="tooltip"
        :aria-label="tooltip"
    >
        <!-- 12px suits the 12px grid of our chip glyphs. Not `size-3`, which main.css snaps to 16px. -->
        <svg
            v-if="svg"
            class="size-[0.75rem]"
            :viewBox="svg.viewBox"
            aria-hidden="true"
        >
            <path fill="currentColor" :d="svg.d" />
        </svg>
        <UIcon v-else :name="icon" class="size-[0.75rem]" />
    </span>
</template>
