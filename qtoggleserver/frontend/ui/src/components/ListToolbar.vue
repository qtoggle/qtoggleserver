<script setup lang="ts">
import {pageScrolled, useTopBarExtension} from '@/utils/top-bar'

defineProps<{
    /** A sticky header row follows it and draws the scroll shadow instead. */
    headerBelow?: boolean
}>()

useTopBarExtension(() => true)
</script>

<template>
    <!-- It sticks and extends the top bar below its line. Its ::before is its backdrop, in the bar's color, from
         the page's top padding and across the whole panel. A header row below it takes over the bottom edge. -->
    <div
        class="sticky top-0 z-5 flex flex-wrap items-center gap-x-3 gap-y-2 pb-3 before:absolute before:-top-4
            before:bottom-0 before:-z-1 before:panel-wide before:bg-(--app-chrome) before:transition-shadow
            sm:before:-top-6"
        :class="[
            headerBelow ? '-mb-6' : 'before:border-b before:border-default',
            pageScrolled && !headerBelow && 'before:shadow-[0_5px_8px_-5px_rgb(0_0_0/0.2)]'
        ]"
        data-testid="list-toolbar"
    >
        <div class="min-w-48 flex-1 sm:max-w-sm">
            <slot name="search" />
        </div>
        <div v-if="$slots.default" class="ml-auto flex flex-wrap items-center gap-x-4 gap-y-2">
            <slot />
        </div>
        <!-- A full-width row under the search, such as the path of the group being shown. -->
        <div v-if="$slots.below" class="min-w-0 basis-full">
            <slot name="below" />
        </div>
    </div>
</template>
