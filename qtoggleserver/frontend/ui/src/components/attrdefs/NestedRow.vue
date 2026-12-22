<script setup lang="ts">
import TipButton from '@/components/TipButton.vue'
import {strings} from '@/strings'

/** A row that edits one item of a list or one entry of an object, with a button that removes it. */
defineProps<{
    error?: string | null
    readonly?: boolean
}>()
defineEmits<{remove: []}>()
</script>

<template>
    <div data-testid="nested-row">
        <div class="flex items-center gap-2">
            <slot />
            <TipButton
                v-if="!readonly"
                :tip="strings.attrdefs.nested.remove"
                :aria-label="strings.attrdefs.nested.remove"
                icon="i-bi-x-lg"
                color="neutral"
                variant="ghost"
                size="sm"
                data-testid="nested-row-remove"
                @click="$emit('remove')"
            />
        </div>
        <p v-if="error" class="mt-1 text-error" data-testid="nested-error">
            {{ error }}
        </p>
    </div>
</template>
