<script setup lang="ts">
import {useId} from 'vue'

defineProps<{title: string}>()

const headingId = useId()
</script>

<template>
    <!-- A group of fields in a dialog or side panel. Page forms use FormSection, which needs more room. -->
    <div role="group" :aria-labelledby="headingId">
        <h3 :id="headingId" class="mb-3 text-xs font-semibold tracking-wide text-muted uppercase">
            {{ title }}
        </h3>
        <div class="flex flex-col gap-4">
            <slot />
        </div>
    </div>
</template>
