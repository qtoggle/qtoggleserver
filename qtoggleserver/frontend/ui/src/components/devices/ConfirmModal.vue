<script setup lang="ts">
import {strings} from '@/strings'
import {useDialogHistory} from '@/utils/dialog-history'

const props = defineProps<{question: string | null, danger?: boolean}>()
const emit = defineEmits<{answer: [yes: boolean]}>()

useDialogHistory(() => !!props.question, () => emit('answer', false))

const f = strings.devices.form
</script>

<template>
    <UModal
        :open="!!question"
        :title="f.confirmTitle"
        :description="question ?? undefined"
        @update:open="open => !open && emit('answer', false)"
    >
        <template #footer>
            <div class="flex w-full justify-end gap-2">
                <UButton
                    :label="f.cancel"
                    color="neutral"
                    variant="ghost"
                    @click="emit('answer', false)"
                />
                <UButton
                    :label="f.confirm"
                    :color="danger ? 'error' : 'primary'"
                    data-testid="device-confirm-yes"
                    @click="emit('answer', true)"
                />
            </div>
        </template>
    </UModal>
</template>
