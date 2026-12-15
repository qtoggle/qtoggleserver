<script setup lang="ts" generic="T">
// Editable rows with an add button and a remove button per row; the form owns the data.
import TipButton from '@/components/TipButton.vue'
import {strings} from '@/strings'

defineProps<{rows: T[], itemLabel: string, min?: number, max?: number}>()
const emit = defineEmits<{add: [], remove: [index: number]}>()
</script>

<template>
    <div class="flex flex-col gap-3" data-testid="list-field">
        <div
            v-for="(row, index) in rows"
            :key="index"
            class="flex flex-col gap-3 rounded-md border border-default p-3"
            data-testid="list-row"
        >
            <div class="flex items-center justify-between">
                <span class="text-sm font-medium">{{ itemLabel }} {{ index + 1 }}</span>
                <TipButton
                    :tip="strings.widgets.remove"
                    icon="i-bi-trash"
                    color="neutral"
                    variant="outline"
                    size="xs"
                    :disabled="rows.length <= (min ?? 0)"
                    :aria-label="strings.widgets.remove"
                    data-testid="list-remove"
                    @click="emit('remove', index)"
                />
            </div>
            <slot :row="row" :index="index" />
        </div>
        <UButton
            icon="i-bi-plus"
            :label="strings.widgets.add"
            color="neutral"
            variant="outline"
            class="self-start"
            :disabled="max !== undefined && rows.length >= max"
            data-testid="list-add"
            @click="emit('add')"
        />
    </div>
</template>
