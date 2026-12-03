<script setup lang="ts">
export type ChipColor = 'yellow' | 'blue' | 'cyan' | 'magenta' | 'gray'

defineProps<{icon: string, color: ChipColor, size?: 'sm' | 'md', tooltip: string}>()

// Full class names, so Tailwind can see them. The tint is the palette color; the glyph is its text-safe version.
const COLORS: Record<ChipColor, string> = {
    yellow: 'bg-(--qt-yellow)/15 text-(--qt-yellow-strong) dark:bg-(--qt-yellow)/20',
    blue: 'bg-(--qt-blue)/15 text-(--qt-blue-strong) dark:bg-(--qt-blue)/20',
    cyan: 'bg-(--qt-cyan)/15 text-(--qt-cyan-strong) dark:bg-(--qt-cyan)/20',
    magenta: 'bg-(--qt-magenta)/15 text-(--qt-magenta-strong) dark:bg-(--qt-magenta)/20',
    gray: 'bg-(--qt-gray)/15 text-(--qt-gray-strong) dark:bg-(--qt-gray)/20'
}
const SIZES = {sm: 'size-5 rounded text-sm', md: 'size-6 rounded-[5px] text-base'}
</script>

<template>
    <UTooltip :text="tooltip">
        <span
            class="inline-flex shrink-0 items-center justify-center"
            :class="[COLORS[color], SIZES[size || 'sm']]"
            role="img"
            :title="tooltip"
            :aria-label="tooltip"
        >
            <UIcon :name="icon" />
        </span>
    </UTooltip>
</template>
