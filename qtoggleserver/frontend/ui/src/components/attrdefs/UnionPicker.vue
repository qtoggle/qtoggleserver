<script setup lang="ts">
import {computed} from 'vue'

import {hasOwnNull, notSetLabel, variantLabel} from '@/attrdefs/build'
import type {UnionValue} from '@/attrdefs/nested'
import {newUIValue} from '@/attrdefs/nested'
import type {Attrdef} from '@/attrdefs/types'
import SegmentedControl from '@/components/SegmentedControl.vue'
import {strings} from '@/strings'
import {formatText} from '@/utils/format'

import ChoiceSelect from './ChoiceSelect.vue'

/** Picks the variant of a union, or that there is no value. Another variant starts with an empty value. */
const props = defineProps<{
    def: Attrdef
    label: string
    /** The value may be missing. */
    clearable?: boolean
    /** Always a dropdown, for rows. */
    narrow?: boolean
}>()
const model = defineModel<UnionValue | null | undefined>({required: true})

const NOT_SET = '__not_set__'
const NONE = '__none__'
// More or longer choices than these don't fit beside a label on a phone.
const MAX_SEGMENTS = 3
const MAX_SEGMENTS_LENGTH = 30

const offersNull = computed(() => (props.clearable ? hasOwnNull(props.def, true) : !!props.def.nullable))
const items = computed(() => [
    ...(props.clearable ? [{value: NOT_SET, label: notSetLabel(props.def)}] : []),
    ...(offersNull.value ? [{value: NONE, label: strings.attrdefs.nested.none}] : []),
    ...(props.def.variants ?? []).map((variant, i) => ({value: String(i), label: variantLabel(variant)}))
])
const segmented = computed(() => (
    !props.narrow && items.value.length <= MAX_SEGMENTS &&
    items.value.reduce((length, item) => length + item.label.length, 0) <= MAX_SEGMENTS_LENGTH
))
const picked = computed({
    get: () => {
        if (model.value) {
            return String(model.value.variant)
        }

        return model.value === null && offersNull.value ? NONE : NOT_SET
    },
    set: (value: string | number | boolean | undefined) => {
        if (value === picked.value) {
            return
        }
        if (value === NOT_SET) {
            model.value = undefined
        }
        else if (value === NONE) {
            model.value = null
        }
        else {
            const variant = Number(value)
            model.value = {variant, value: newUIValue(props.def.variants?.[variant] ?? {})}
        }
    }
})
const pickerLabel = computed(() => formatText(strings.attrdefs.nested.type, {field: props.label}))
</script>

<template>
    <SegmentedControl
        v-if="segmented"
        v-model="picked"
        :items="items"
        :aria-label="pickerLabel"
        data-testid="union-picker"
    />
    <ChoiceSelect
        v-else
        v-model="picked"
        :items="items"
        :class="!narrow && 'max-w-48'"
        :aria-label="pickerLabel"
        data-testid="union-picker"
    />
</template>
