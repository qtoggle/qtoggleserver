<script setup lang="ts">
import {computed} from 'vue'

type Value = string | number | boolean

const props = withDefaults(defineProps<{
    items: {value: Value, label: string, icon?: string}[]
    disabled?: boolean
    size?: 'xs' | 'sm' | 'md'
    fill?: boolean
}>(), {size: 'sm'})
const model = defineModel<Value | undefined>()

// UTabs only takes strings and numbers, so every value goes through its index.
const tabItems = computed(() => props.items.map((item, index) => ({
    value: String(index), label: item.label, icon: item.icon, disabled: props.disabled
})))
const selected = computed(() => {
    const index = props.items.findIndex(item => item.value === model.value)

    return index < 0 ? undefined : String(index)
})

function select(index: string | number): void {
    model.value = props.items[Number(index)]?.value
}
</script>

<template>
    <UTabs
        :items="tabItems"
        :model-value="selected"
        :content="false"
        :size="props.size"
        :class="props.fill ? 'w-full' : 'w-fit max-w-full'"
        :ui="{list: props.disabled ? 'opacity-60' : ''}"
        @update:model-value="select"
    />
</template>
