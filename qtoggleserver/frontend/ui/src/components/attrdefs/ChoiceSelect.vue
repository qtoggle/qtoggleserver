<script setup lang="ts">
import {computed, ref} from 'vue'

import type {ChoiceItem} from '@/attrdefs/build'
import {searchRegExp} from '@/utils/search'

const props = defineProps<{items: ChoiceItem[], placeholder?: string}>()
const model = defineModel<string | number>()

/**
 * Past this many choices, use a searchable menu that renders only the rows in view. A closed `USelect` still renders
 * every item, which makes long lists such as time zones take seconds on slow devices.
 */
const LONG_LIST = 50

const searchable = computed(() => props.items.length > LONG_LIST || props.items.some(item => item.phrase))
// Skipping rows out of view needs rows of the same height, but ids may wrap.
const virtualize = computed(() => !props.items.some(item => item.id))
const search = ref('')
const foundItems = computed(() => {
    const re = searchRegExp(search.value)

    return re ? props.items.filter(item => item.pinned || re.test(item.phrase ?? item.label)) : props.items
})
const selected = computed(() => props.items.find(item => item.value === model.value))

const open = ref(false)
// A closed select only shows the chosen item, so it gets no others to render.
const shownItems = computed(() => open.value ? props.items : props.items.filter(item => item.value === model.value))
</script>

<template>
    <USelectMenu
        v-if="searchable"
        v-model="model"
        v-model:search-term="search"
        :items="foundItems"
        value-key="value"
        ignore-filter
        :virtualize="virtualize"
        class="w-full"
    >
        <span v-if="selected" class="flex min-w-0 flex-wrap items-baseline gap-x-2 text-start">
            <span class="max-w-full truncate">{{ selected.label }}</span>
            <span v-if="selected.id" class="text-xs break-all text-muted">{{ selected.id }}</span>
        </span>
        <span v-else class="truncate text-dimmed">{{ placeholder ?? '\xA0' }}</span>
        <template v-if="!virtualize" #item-description="{item}">
            <span v-if="item.description" class="block truncate">{{ item.description }}</span>
            <span v-if="item.id" class="block text-xs break-all whitespace-normal">{{ item.id }}</span>
        </template>
    </USelectMenu>
    <USelect
        v-else
        v-model="model"
        v-model:open="open"
        :items="shownItems"
        :placeholder="placeholder"
        class="w-full"
    />
</template>
