<script setup lang="ts">
// The groups a row of a search through all groups sits in.
defineProps<{path: string}>()
</script>

<template>
    <span class="flex min-w-0 items-center gap-1 text-xs text-muted" data-cell="group-trail">
        <UIcon name="i-bi-collection" class="size-3 shrink-0" />
        <span class="truncate">{{ path }}</span>
    </span>
</template>
