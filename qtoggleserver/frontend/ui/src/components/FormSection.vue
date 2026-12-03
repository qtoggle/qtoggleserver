<script setup lang="ts">
defineProps<{
    title: string
    description?: string
    /** Shows the title in red, for risky actions. */
    danger?: boolean
    /** Lays the fields out as a plain list, without the title column. */
    flat?: boolean
}>()
</script>

<template>
    <div v-if="flat" class="contents">
        <slot />
    </div>
    <section
        v-else
        class="grid gap-x-8 gap-y-4 border-t border-default py-8 first:border-t-0 first:pt-0 lg:grid-cols-3"
        data-testid="form-section"
    >
        <div class="min-w-0">
            <h2
                class="font-semibold"
                :class="danger ? 'text-error' : 'text-highlighted'"
                data-testid="form-section-title"
            >
                {{ title }}
            </h2>
            <p v-if="description" class="mt-1 text-sm text-muted">
                {{ description }}
            </p>
        </div>
        <div class="flex min-w-0 flex-col gap-5 lg:col-span-2">
            <slot />
        </div>
    </section>
</template>
