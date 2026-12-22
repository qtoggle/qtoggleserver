<script setup lang="ts">
import {computed, useTemplateRef, watch} from 'vue'

import {fieldKind} from '@/attrdefs/build'
import type {EntryPath, PathStep} from '@/attrdefs/entries'
import {keyDef} from '@/attrdefs/entries'
import type {MapEntry} from '@/attrdefs/nested'
import {strings} from '@/strings'
import {useDialogHistory} from '@/utils/dialog-history'

import AttrdefField from './AttrdefField.vue'
import PropertyFields from './PropertyFields.vue'

/** A side panel that edits an entry of a list or a map. Entries inside it open in the same panel. */
const props = defineProps<{
    /** The values that lead to the entry, which comes last. */
    steps: PathStep[] | null
}>()
const open = defineModel<boolean>('open', {required: true})
const emit = defineEmits<{show: [path: EntryPath], change: [path: EntryPath, change: Partial<MapEntry>]}>()

const step = computed(() => props.steps?.at(-1))
const keyName = computed(() => {
    const holder = props.steps?.at(-2)

    return holder ? keyDef(holder.def) : {}
})
/** The value of a map entry doesn't repeat the key, which shows above it. */
const valueLabel = computed(() => (
    step.value?.def.display_name ||
    (step.value?.entry?.key === undefined ? step.value?.label : strings.attrdefs.nested.value)
))
const pathKey = computed(() => step.value?.path.join('/'))
const content = useTemplateRef('content')

// Without this, another entry would show scrolled as far as the one before it.
watch(pathKey, () => content.value?.parentElement?.scrollTo({top: 0}), {flush: 'post'})

useDialogHistory(() => open.value, () => {
    open.value = false
})

// The entry may go away on the server.
watch(step, () => {
    if (!step.value) {
        open.value = false
    }
})

function change(value: Partial<MapEntry>): void {
    if (step.value) {
        emit('change', step.value.path, value)
    }
}
</script>

<template>
    <USlideover v-model:open="open">
        <template #title>
            <span class="flex flex-wrap items-center gap-1" data-testid="entry-path">
                <template v-for="(item, i) in steps" :key="i">
                    <UIcon v-if="i" name="i-bi-chevron-right" class="size-3 shrink-0 text-muted" />
                    <UButton
                        v-if="item.entry && item !== step"
                        :label="item.label"
                        color="neutral"
                        variant="link"
                        class="p-0 text-base"
                        @click="$emit('show', item.path)"
                    />
                    <span v-else class="min-w-0 wrap-anywhere" :class="item !== step && 'font-normal text-muted'">
                        {{ item.label }}
                    </span>
                </template>
            </span>
        </template>
        <template #body>
            <div
                v-if="step"
                ref="content"
                :key="pathKey"
                class="flex flex-col gap-4"
                data-testid="entry-panel"
            >
                <AttrdefField
                    v-if="step.entry?.key !== undefined && step.def.modifiable"
                    name="key"
                    :def="keyName"
                    :model-value="step.entry.key"
                    :error="step.entry.keyError"
                    data-testid="entry-key"
                    @update:model-value="change({key: String($event ?? '')})"
                />
                <template v-if="fieldKind(step.def) === 'group' && step.value">
                    <p v-if="step.errors?.message" class="text-sm text-error" data-testid="nested-error">
                        {{ step.errors.message }}
                    </p>
                    <PropertyFields
                        :def="step.def"
                        :path="step.path"
                        :model-value="step.value as Record<string, unknown>"
                        :errors="step.errors?.inside"
                        @update:model-value="change({value: $event})"
                    />
                </template>
                <AttrdefField
                    v-else
                    :name="String(step.path.at(-1))"
                    :def="step.def"
                    :path="step.path"
                    :label="valueLabel"
                    :model-value="step.value"
                    :error="step.errors?.message"
                    :inside="step.errors?.inside"
                    @update:model-value="change({value: $event})"
                />
            </div>
        </template>
    </USlideover>
</template>
