<script setup lang="ts">
import {computed, ref, useAttrs, watch} from 'vue'

import type {ChoiceItem} from '@/attrdefs/build'
import {strings} from '@/strings'

import ChoiceSelect from './ChoiceSelect.vue'

defineOptions({inheritAttrs: false})

const props = defineProps<{items: ChoiceItem[], maxlength?: number}>()
const model = defineModel<string>({required: true})

const attrs = useAttrs()
const label = computed(() => attrs['aria-label'] as string | undefined)

const CUSTOM = '__custom__'

const known = (value: string): boolean => props.items.some(item => item.value === value)
// A value that is not among the choices, such as one set elsewhere, shows as custom text.
const custom = ref(!!model.value && !known(model.value))
let typed: string | undefined

// While the user types, the text may match a choice for a moment. Any other change brings in a different value.
watch(model, (value) => {
    if (value !== typed) {
        typed = undefined
        custom.value = !!value && !known(value)
    }
})
// The choices may arrive after the form, once they are fetched.
watch(() => props.items, () => {
    if (model.value) {
        custom.value = !known(model.value)
    }
})

const selected = computed(() => custom.value ? CUSTOM : known(model.value) ? model.value : undefined)
const allItems = computed(() => [...props.items, {label: strings.attrdefs.custom, value: CUSTOM, pinned: true}])

function select(value: string | number | undefined): void {
    if (value === undefined) {
        return
    }
    if (value === CUSTOM) {
        custom.value = true
        return
    }
    custom.value = false
    model.value = String(value)
}

function type(value: string): void {
    typed = value
    model.value = value
}
</script>

<template>
    <div class="flex flex-col gap-2">
        <ChoiceSelect
            v-bind="$attrs"
            :model-value="selected"
            :items="allItems"
            :placeholder="strings.attrdefs.choose"
            data-testid="combo-select"
            @update:model-value="select"
        />
        <UInput
            v-if="custom"
            :model-value="model"
            :aria-label="label"
            :maxlength="maxlength"
            :placeholder="strings.attrdefs.customPlaceholder"
            autocomplete="off"
            class="w-full"
            data-testid="combo-custom"
            @update:model-value="type(String($event))"
        />
    </div>
</template>
