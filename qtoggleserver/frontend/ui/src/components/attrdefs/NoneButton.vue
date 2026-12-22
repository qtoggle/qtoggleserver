<script setup lang="ts">
import {strings} from '@/strings'

/** Switches a value that may be missing between null and missing, which stands for its default. */
defineProps<{field: string}>()
const model = defineModel<unknown>({required: true})
</script>

<template>
    <UButton
        :label="strings.attrdefs.nested.none"
        :aria-label="`${strings.attrdefs.nested.none} ${field}`"
        :aria-pressed="model === null"
        :color="model === null ? 'primary' : 'neutral'"
        variant="subtle"
        data-testid="none-button"
        @click="model = model === null ? undefined : null"
    />
</template>
