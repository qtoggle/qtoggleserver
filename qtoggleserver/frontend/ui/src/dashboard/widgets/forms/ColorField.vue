<script setup lang="ts">
import {computed} from 'vue'

import {COLOR_NAMES, resolveColor} from '@/dashboard/colors'
import {strings} from '@/strings'

const model = defineModel<string>({required: true})

const items = computed(() => {
    const named = COLOR_NAMES.map(name => ({value: `@${name}-color`, label: strings.widgets.colors[name] ?? name}))
    // Configs may hold a custom color, such as `#123456`; keep it on offer.
    if (model.value && !named.some(i => i.value === model.value)) {
        named.unshift({value: model.value, label: model.value})
    }
    return named
})
</script>

<template>
    <USelectMenu
        v-model="model"
        :items="items"
        value-key="value"
        class="w-full"
        data-testid="color-field"
    >
        <template #leading>
            <span class="block size-4 rounded-full ring-1 ring-default" :style="{background: resolveColor(model)}" />
        </template>
        <template #item-leading="{item}">
            <span
                class="block size-4 rounded-full ring-1 ring-default"
                :style="{background: resolveColor(item.value)}"
            />
        </template>
    </USelectMenu>
</template>
