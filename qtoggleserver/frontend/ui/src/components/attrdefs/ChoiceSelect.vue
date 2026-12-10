<script setup lang="ts">
import {computed, ref} from 'vue'

import type {ChoiceItem} from '@/attrdefs/build'

const props = defineProps<{items: ChoiceItem[], placeholder?: string}>()
const model = defineModel<string | number>()

/**
 * Past this many choices, use a searchable menu that renders only the rows in view. A closed `USelect` still renders
 * every item, which makes long lists such as time zones take seconds on slow devices.
 */
const LONG_LIST = 50

const long = computed(() => props.items.length > LONG_LIST)
const open = ref(false)
// A closed select only shows the chosen item, so it gets no others to render.
const shownItems = computed(() => open.value ? props.items : props.items.filter(item => item.value === model.value))
</script>

<template>
    <USelectMenu
        v-if="long"
        v-model="model"
        :items="items"
        value-key="value"
        :placeholder="placeholder"
        virtualize
        class="w-full"
    />
    <USelect
        v-else
        v-model="model"
        v-model:open="open"
        :items="shownItems"
        :placeholder="placeholder"
        class="w-full"
    />
</template>
