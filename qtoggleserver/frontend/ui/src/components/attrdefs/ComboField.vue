<script setup lang="ts">
import {computed, ref, watch} from 'vue'

import type {ChoiceItem} from '@/attrdefs/build'
import {strings} from '@/strings'

import ChoiceSelect from './ChoiceSelect.vue'

const props = defineProps<{items: ChoiceItem[], maxlength?: number}>()
const model = defineModel<string>({required: true})

const CUSTOM = '__custom__'

const known = (value: string): boolean => props.items.some(item => item.value === value)
// A value that is not among the choices, such as one set elsewhere, shows as custom text.
const custom = ref(!!model.value && !known(model.value))

watch(model, (value) => {
    if (value && !known(value)) {
        custom.value = true
    }
})
// The choices may arrive after the form, once they are fetched.
watch(() => props.items, () => {
    if (model.value) {
        custom.value = !known(model.value)
    }
})

const selected = computed(() => custom.value ? CUSTOM : known(model.value) ? model.value : undefined)
const allItems = computed(() => [...props.items, {label: strings.attrdefs.custom, value: CUSTOM}])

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
</script>

<template>
    <div class="flex flex-col gap-2">
        <ChoiceSelect
            :model-value="selected"
            :items="allItems"
            :placeholder="strings.attrdefs.choose"
            data-testid="combo-select"
            @update:model-value="select"
        />
        <UInput
            v-if="custom"
            v-model="model"
            :maxlength="maxlength"
            :placeholder="strings.attrdefs.customPlaceholder"
            autocomplete="off"
            class="w-full"
            data-testid="combo-custom"
        />
    </div>
</template>
