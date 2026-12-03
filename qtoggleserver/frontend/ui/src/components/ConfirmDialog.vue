<script setup lang="ts">
import {computed, ref, watch} from 'vue'

import type {ConfirmOptions} from '@/utils/use-confirm'
import {answerConfirm, pendingConfirm} from '@/utils/use-confirm'
import {formatText} from '@/utils/format'
import {strings} from '@/strings'
import {useDialogHistory} from '@/utils/dialog-history'

const NAME_MARK = '%(name)s'

const c = strings.confirm

// Kept after answering, so the text does not change while the dialog fades out.
const shown = ref<ConfirmOptions | null>(null)
const typed = ref('')
const open = computed(() => !!pendingConfirm.value)

watch(pendingConfirm, (pending) => {
    if (pending) {
        shown.value = pending.options
        typed.value = ''
    }
})
useDialogHistory(() => open.value, () => answerConfirm(false))

const danger = computed(() => !!shown.value?.danger)
const plainTitle = computed(() => formatText(shown.value?.title ?? '', {name: shown.value?.name}))
const titleParts = computed(() => (shown.value?.title ?? '').split(NAME_MARK))
// Case matters: the name is shown exactly as typed, and a deliberate match is the point.
const matches = computed(() => shown.value?.typeName == null || typed.value === shown.value.typeName)

function submit(): void {
    if (matches.value) {
        answerConfirm(true)
    }
}
</script>

<template>
    <UModal
        :open="open"
        :title="plainTitle"
        :description="plainTitle"
        :ui="{content: 'max-w-md'}"
        @update:open="isOpen => !isOpen && answerConfirm(false)"
    >
        <template #content>
            <form
                autocomplete="off"
                class="flex flex-col gap-5 p-6"
                data-testid="confirm-dialog"
                @submit.prevent="submit"
            >
                <div class="flex gap-4">
                    <div
                        class="flex size-10 shrink-0 items-center justify-center rounded-full"
                        :class="danger ? 'bg-error/10 text-error' : 'bg-primary/10 text-primary'"
                    >
                        <UIcon :name="danger ? 'i-bi-exclamation-triangle' : 'i-bi-question-circle'" class="size-5" />
                    </div>
                    <div class="flex min-w-0 flex-col gap-1.5">
                        <h2 class="text-base font-semibold break-words text-highlighted" data-testid="confirm-title">
                            <template v-if="titleParts.length > 1 && shown?.name != null">
                                {{ titleParts[0] }}<em class="italic">{{ shown.name }}</em>{{ titleParts[1] }}
                            </template>
                            <template v-else>
                                {{ plainTitle }}
                            </template>
                        </h2>
                        <p v-if="shown?.description" class="text-sm text-muted" data-testid="confirm-text">
                            {{ shown.description }}
                        </p>
                    </div>
                </div>
                <UFormField
                    v-if="shown?.typeName != null"
                    :label="formatText(c.typeToConfirm, {name: shown.typeName})"
                >
                    <UInput
                        v-model="typed"
                        class="w-full"
                        autocomplete="off"
                        data-testid="confirm-typed"
                    />
                </UFormField>
                <div class="flex justify-end gap-2">
                    <UButton
                        type="button"
                        :label="c.cancel"
                        color="neutral"
                        variant="outline"
                        data-testid="confirm-cancel"
                        @click="answerConfirm(false)"
                    />
                    <UButton
                        type="submit"
                        :label="shown?.action"
                        :color="danger ? 'error' : 'primary'"
                        :disabled="!matches"
                        data-testid="confirm-yes"
                    />
                </div>
            </form>
        </template>
    </UModal>
</template>
