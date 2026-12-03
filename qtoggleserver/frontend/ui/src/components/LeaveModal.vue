<script setup lang="ts">
import {strings} from '@/strings'

defineProps<{open: boolean}>()
const emit = defineEmits<{answer: [leave: boolean]}>()
</script>

<template>
    <UModal
        :open="open"
        :title="strings.leave.title"
        :description="strings.leave.question"
        @update:open="isOpen => !isOpen && emit('answer', false)"
    >
        <template #footer>
            <div class="flex w-full justify-end gap-2">
                <UButton
                    :label="strings.leave.stay"
                    color="neutral"
                    variant="outline"
                    @click="emit('answer', false)"
                />
                <UButton :label="strings.leave.leave" data-testid="leave-confirm" @click="emit('answer', true)" />
            </div>
        </template>
    </UModal>
</template>
