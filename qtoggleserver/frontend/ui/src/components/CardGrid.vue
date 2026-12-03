<script setup lang="ts">
defineProps<{dense?: boolean}>()
</script>

<template>
    <div class="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3" :class="dense ? 'xl:grid-cols-4' : ''">
        <slot />
    </div>
</template>
