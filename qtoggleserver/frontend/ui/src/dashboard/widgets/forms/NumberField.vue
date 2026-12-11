<script setup lang="ts">
// A number input for config values: any fraction stays as typed, and there are no thousands separators.
defineProps<{min?: number, max?: number, step?: number}>()
const model = defineModel<number>({required: true})
</script>

<template>
    <UInputNumber
        v-model="model"
        invert-wheel-change
        :min="min"
        :max="max"
        :step="step"
        :step-snapping="false"
        :format-options="{useGrouping: false, maximumFractionDigits: 10}"
        class="w-full"
    />
</template>
