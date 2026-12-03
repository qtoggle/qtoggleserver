<script setup lang="ts">
import {computed, ref, useTemplateRef, watch} from 'vue'

import {strings} from '@/strings'
import {useDialogHistory} from '@/utils/dialog-history'
import {formatText} from '@/utils/format'

const props = defineProps<{label: string, targets: {value: string, label: string}[]}>()
const open = defineModel<boolean>('open', {required: true})
const emit = defineEmits<{move: [target: string]}>()

const d = strings.dashboard
const target = ref<string | undefined>()
const cancel = useTemplateRef<{$el: HTMLElement}>('cancel')
const title = computed(() => formatText(d.moveTitle, {name: props.label}))
const parts = computed(() => d.moveTitle.split('%(name)s'))

watch(open, (value) => {
    if (value) {
        target.value = undefined
    }
})
useDialogHistory(() => open.value, () => {
    open.value = false
})

function submit(): void {
    if (target.value) {
        emit('move', target.value)
    }
}
</script>

<template>
    <UModal
        v-model:open="open"
        :title="title"
        :description="d.moveText"
        :ui="{content: 'max-w-md'}"
        :content="{onOpenAutoFocus: (e: Event) => { e.preventDefault(); cancel?.$el.focus() }}"
    >
        <template #content>
            <form class="flex flex-col gap-5 p-6" data-testid="move-dialog" @submit.prevent="submit">
                <div class="flex min-w-0 flex-col gap-1.5">
                    <h2 class="text-base font-semibold break-words text-highlighted" data-testid="move-title">
                        {{ parts[0] }}<em class="italic">{{ label }}</em>{{ parts[1] }}
                    </h2>
                    <p class="text-sm text-muted">
                        {{ d.moveText }}
                    </p>
                </div>
                <USelectMenu
                    v-model="target"
                    :items="targets"
                    value-key="value"
                    :placeholder="d.movePick"
                    class="w-full"
                    data-testid="move-target"
                />
                <div class="flex justify-end gap-2">
                    <UButton
                        ref="cancel"
                        type="button"
                        :label="d.cancel"
                        color="neutral"
                        variant="outline"
                        data-testid="move-cancel"
                        @click="open = false"
                    />
                    <UButton
                        type="submit"
                        :label="d.moveAction"
                        :disabled="!target"
                        data-testid="move-confirm"
                    />
                </div>
            </form>
        </template>
    </UModal>
</template>
