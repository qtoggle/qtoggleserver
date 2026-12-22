<script setup lang="ts">
// Like NumberField, but empty is a value too, such as "automatic" for a chart limit.
defineProps<{step?: number, placeholder?: string}>()
const model = defineModel<number | null>({required: true})
</script>

<template>
    <UInputNumber
        v-model="model"
        invert-wheel-change
        :step="step"
        :placeholder="placeholder"
        :step-snapping="false"
        :format-options="{useGrouping: false, maximumFractionDigits: 10}"
        class="w-full"
    />
</template>
