<script setup lang="ts">
import {computed, useId} from 'vue'

import {innerDef} from '@/attrdefs/build'
import type {EntryPath} from '@/attrdefs/entries'
import type {UnionValue} from '@/attrdefs/nested'
import {isNested, variantDefs} from '@/attrdefs/nested'
import type {Attrdef, FieldErrors} from '@/attrdefs/types'

import AttrdefField from './AttrdefField.vue'
import AttrdefInput from './AttrdefInput.vue'
import NestedField from './NestedField.vue'
import UnionPicker from './UnionPicker.vue'

/** A value that may be of more than one type: a picker for the type, and the field for the picked one. */
const props = defineProps<{
    name: string
    def: Attrdef
    path: EntryPath
    label: string
    error?: string | null
    inside?: Record<string, FieldErrors>
    /** The value may be missing. */
    clearable?: boolean
    warning?: string | null
}>()
const model = defineModel<UnionValue | null | undefined>({required: true})

const labelId = useId()

const variantDef = computed(() => {
    const variant = variantDefs(props.def)[model.value?.variant ?? 0]

    return variant && innerDef(variant, !!props.def.modifiable)
})
const mandatory = computed(() => props.def.required && !props.def.nullable)

function set(value: unknown): void {
    if (model.value) {
        model.value = {...model.value, value}
    }
}
</script>

<template>
    <!-- A read-only value needs no type: it shows as a plain field of its variant. -->
    <AttrdefField
        v-if="!def.modifiable && variantDef"
        :name="name"
        :def="{...variantDef, description: def.description}"
        :path="path"
        :label="label"
        :model-value="model?.value"
        :warning="warning"
    />
    <div
        v-else
        role="group"
        :aria-labelledby="labelId"
        class="text-sm"
        :data-testid="`attr-${name}`"
    >
        <div class="flex flex-wrap items-center justify-between gap-2">
            <span
                :id="labelId"
                class="font-medium text-default"
                :class="mandatory && `after:ms-0.5 after:text-error after:content-['*']`"
            >
                {{ label }}
            </span>
            <UnionPicker
                v-model="model"
                :def="def"
                :label="label"
                :clearable="clearable"
            />
        </div>
        <p v-if="def.description" class="text-muted">
            {{ def.description }}
        </p>

        <div v-if="model && variantDef" class="mt-1">
            <NestedField
                v-if="isNested(variantDef)"
                bare
                :name="name"
                :def="variantDef"
                :path="path"
                :label="label"
                :model-value="model.value"
                :error="error"
                :inside="inside"
                @update:model-value="set"
            />
            <AttrdefInput
                v-else
                :name="name"
                :def="variantDef"
                :label="label"
                :aria-label="label"
                :model-value="model.value"
                @update:model-value="set"
            />
        </div>

        <p v-if="error && !(variantDef && isNested(variantDef))" class="mt-2 text-error" data-testid="nested-error">
            {{ error }}
        </p>
        <p v-if="warning" class="mt-1 flex items-start gap-1 text-warning" data-testid="attr-warning">
            <UIcon name="i-bi-exclamation-triangle" class="mt-0.5 size-4 shrink-0" />
            {{ warning }}
        </p>
    </div>
</template>
