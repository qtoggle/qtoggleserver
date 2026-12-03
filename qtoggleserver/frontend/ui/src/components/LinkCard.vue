<script setup lang="ts">
defineProps<{to: string}>()
</script>

<template>
    <!-- The link stretches over the whole card, so extra controls in `corner` must sit above it. -->
    <div
        class="group/card relative flex min-w-0 rounded-lg bg-elevated/50 ring-1 ring-default transition
            hover:bg-elevated hover:ring-accented dark:bg-elevated dark:hover:bg-accented
            has-[a:focus-visible]:ring-2 has-[a:focus-visible]:ring-primary"
    >
        <RouterLink
            :to="to"
            class="flex min-w-0 flex-1 flex-col gap-2 rounded-lg p-4 outline-none after:absolute after:inset-0
                after:rounded-lg after:content-['']"
        >
            <slot />
        </RouterLink>
        <div v-if="$slots.corner" class="absolute top-2 right-2 z-10">
            <slot name="corner" />
        </div>
    </div>
</template>
