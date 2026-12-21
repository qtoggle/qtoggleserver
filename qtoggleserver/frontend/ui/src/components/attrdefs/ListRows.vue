<script setup lang="ts">
import {computed} from 'vue'

import {innerDef} from '@/attrdefs/build'
import {newUIValue} from '@/attrdefs/nested'
import type {Attrdef, FieldErrors} from '@/attrdefs/types'
import {strings} from '@/strings'

import AttrdefInput from './AttrdefInput.vue'
import NestedRow from './NestedRow.vue'

/** The items of a list of simple values, one per row. */
const props = defineProps<{
    name: string
    def: Attrdef
    label: string
    errors?: Record<string, FieldErrors>
}>()
const model = defineModel<unknown[]>({required: true})

const itemDef = computed(() => innerDef(props.def.items ?? {}, true))

function set(i: number, value: unknown): void {
    model.value = model.value.map((item, j) => (i === j ? value : item))
}
</script>

<template>
    <div class="flex flex-col items-start gap-2">
        <NestedRow
            v-for="(item, i) in model"
            :key="i"
            class="w-full"
            :error="errors?.[i]?.message"
            @remove="model = model.filter((_, j) => j !== i)"
        >
            <div class="min-w-0 flex-1">
                <AttrdefInput
                    :model-value="item"
                    :name="name"
                    :def="itemDef"
                    :label="`${label} ${i + 1}`"
                    :aria-label="`${label} ${i + 1}`"
                    @update:model-value="set(i, $event)"
                />
            </div>
        </NestedRow>
        <UButton
            :label="strings.attrdefs.nested.add"
            :aria-label="`${strings.attrdefs.nested.add} ${label}`"
            icon="i-bi-plus-lg"
            color="neutral"
            variant="subtle"
            size="sm"
            :data-testid="`attr-${name}-add`"
            @click="model = [...model, newUIValue(itemDef)]"
        />
    </div>
</template>
