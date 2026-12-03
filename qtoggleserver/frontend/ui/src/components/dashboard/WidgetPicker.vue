<script setup lang="ts">
import {addableWidgets} from '@/dashboard/widgets/registry'
import {strings} from '@/strings'

import '@/dashboard/widgets'

const emit = defineEmits<{pick: [type: string]}>()
const categories = addableWidgets()
</script>

<template>
    <div class="flex flex-col gap-5" data-testid="widget-picker">
        <section v-for="c in categories" :key="c.category">
            <h3 class="mb-2 text-xs font-semibold tracking-wide text-muted uppercase">
                {{ strings.widgets.categories[c.category] }}
            </h3>
            <div class="grid grid-cols-2 gap-2 sm:grid-cols-3">
                <UButton
                    v-for="w in c.widgets"
                    :key="w.type"
                    :icon="w.icon"
                    :label="w.label"
                    color="neutral"
                    variant="outline"
                    class="h-full"
                    :ui="{label: 'whitespace-normal text-left'}"
                    :data-testid="`pick-${w.type}`"
                    @click="emit('pick', w.type)"
                />
            </div>
        </section>
    </div>
</template>
