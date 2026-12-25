<script setup lang="ts">
// Like NumberField, but empty is a value too, such as "automatic" for a chart limit.
defineProps<{step?: number, placeholder?: string}>()
const model = defineModel<number | null>({required: true})

/**
 * Take the number as it is typed. The input itself waits until it loses the focus, and what changes then, such as an
 * error that goes away, can move a button from under the mouse and make its click miss.
 */
function type(event: Event): void {
    const text = (event.target as HTMLInputElement).value
    if (!text) {
        model.value = null
    }
    // Others, such as "5.0", would be rewritten before the user is done
    else if (String(Number(text)) === text) {
        model.value = Number(text)
    }
}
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
        @input="type"
    />
</template>
