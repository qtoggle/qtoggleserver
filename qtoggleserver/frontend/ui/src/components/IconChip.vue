<script setup lang="ts">
export type ChipColor = 'amber' | 'sky' | 'teal' | 'purple' | 'neutral'

defineProps<{icon: string, color: ChipColor, size?: 'sm' | 'md', tooltip: string}>()

// Full class names, so Tailwind can see them.
const COLORS: Record<ChipColor, string> = {
    amber: 'bg-amber-500/15 text-amber-600 dark:bg-amber-400/20 dark:text-amber-400',
    sky: 'bg-sky-500/15 text-sky-600 dark:bg-sky-400/20 dark:text-sky-400',
    teal: 'bg-teal-500/15 text-teal-600 dark:bg-teal-400/20 dark:text-teal-400',
    purple: 'bg-purple-500/15 text-purple-600 dark:bg-purple-400/20 dark:text-purple-400',
    neutral: 'bg-neutral-500/15 text-neutral-600 dark:bg-neutral-400/20 dark:text-neutral-400'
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
