<script setup lang="ts">
import {computed, inject} from 'vue'

import type {EntryPath} from '@/attrdefs/entries'
import {entryDef, entryError, entryTitle} from '@/attrdefs/entries'
import {newUIValue} from '@/attrdefs/nested'
import type {Attrdef, FieldErrors} from '@/attrdefs/types'
import {strings} from '@/strings'

import NestedRow from './NestedRow.vue'
import {OPEN_ENTRY} from './open-entry'

/** The entries of a list or a map that hold lists or objects themselves; clicking one opens it in a side panel. */
const props = defineProps<{
    name: string
    def: Attrdef
    label: string
    path: EntryPath
    errors?: Record<string, FieldErrors>
}>()
const model = defineModel<unknown[]>({required: true})

const open = inject(OPEN_ENTRY, () => {})

const n = strings.attrdefs.nested
const isMap = computed(() => props.def.type === 'object')

function add(): void {
    const i = model.value.length
    const value = newUIValue(entryDef(props.def))
    model.value = [...model.value, isMap.value ? {key: '', value} : value]
    open([...props.path, i])
}
</script>

<template>
    <div class="flex flex-col items-start gap-2">
        <NestedRow
            v-for="(_, i) in model"
            :key="i"
            class="w-full"
            :error="entryError(errors?.[i], isMap)"
            :readonly="!def.modifiable"
            @remove="model = model.filter((_, j) => j !== i)"
        >
            <UButton
                :label="entryTitle(def, model, i)"
                trailing-icon="i-bi-chevron-right"
                :color="errors?.[i] ? 'error' : 'neutral'"
                variant="subtle"
                class="min-w-0 flex-1"
                :ui="{trailingIcon: 'ms-auto size-4'}"
                data-testid="nested-open"
                @click="open([...path, i])"
            />
        </NestedRow>
        <UButton
            v-if="def.modifiable"
            :label="n.add"
            :aria-label="`${n.add} ${label}`"
            icon="i-bi-plus-lg"
            color="neutral"
            variant="subtle"
            size="sm"
            :data-testid="`attr-${name}-add`"
            @click="add"
        />
    </div>
</template>
