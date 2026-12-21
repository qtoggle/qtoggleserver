<script setup lang="ts">
import {computed} from 'vue'

import {innerDef} from '@/attrdefs/build'
import type {MapEntry} from '@/attrdefs/nested'
import {newUIValue} from '@/attrdefs/nested'
import type {Attrdef, FieldErrors} from '@/attrdefs/types'
import {strings} from '@/strings'

import AttrdefInput from './AttrdefInput.vue'
import NestedRow from './NestedRow.vue'

/** The entries of an object with free keys and simple values, one per row. */
const props = defineProps<{
    name: string
    def: Attrdef
    label: string
    errors?: Record<string, FieldErrors>
}>()
const model = defineModel<MapEntry[]>({required: true})

const n = strings.attrdefs.nested
const keyLabel = computed(() => props.def.keys?.display_name || n.key)
const valueLabel = computed(() => props.def.values?.display_name || n.value)
const keyDef = computed(() => ({
    ...innerDef(props.def.keys ?? {type: 'string'}, true), placeholder: keyLabel.value
}))
const valueDef = computed(() => ({...innerDef(props.def.values ?? {}, true), placeholder: valueLabel.value}))

function set(i: number, change: Partial<MapEntry>): void {
    model.value = model.value.map((entry, j) => (i === j ? {...entry, ...change} : entry))
}

function rowError(i: number): string | undefined {
    const inside = props.errors?.[i]?.inside

    return inside?.key?.message ?? inside?.value?.message
}
</script>

<template>
    <div class="flex flex-col items-start gap-2">
        <NestedRow
            v-for="(entry, i) in model"
            :key="i"
            class="w-full"
            :error="rowError(i)"
            @remove="model = model.filter((_, j) => j !== i)"
        >
            <div class="min-w-0 flex-1" data-testid="nested-key">
                <AttrdefInput
                    :model-value="entry.key"
                    :name="name"
                    :def="keyDef"
                    :label="`${keyLabel} ${i + 1}`"
                    :aria-label="`${keyLabel} ${i + 1}`"
                    @update:model-value="set(i, {key: String($event ?? '')})"
                />
            </div>
            <div class="min-w-0 flex-1" data-testid="nested-value">
                <AttrdefInput
                    :model-value="entry.value"
                    :name="name"
                    :def="valueDef"
                    :label="`${valueLabel} ${i + 1}`"
                    :aria-label="`${valueLabel} ${i + 1}`"
                    @update:model-value="set(i, {value: $event})"
                />
            </div>
        </NestedRow>
        <UButton
            :label="n.add"
            :aria-label="`${n.add} ${label}`"
            icon="i-bi-plus-lg"
            color="neutral"
            variant="subtle"
            size="sm"
            :data-testid="`attr-${name}-add`"
            @click="model = [...model, {key: '', value: newUIValue(valueDef)}]"
        />
    </div>
</template>
