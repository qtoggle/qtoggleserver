<script setup lang="ts">
import FormGroup from '@/components/FormGroup.vue'
import {addableWidgets} from '@/dashboard/widgets/registry'
import {strings} from '@/strings'

import '@/dashboard/widgets'

const emit = defineEmits<{pick: [type: string]}>()
const categories = addableWidgets()
</script>

<template>
    <div class="flex flex-col gap-5" data-testid="widget-picker">
        <FormGroup v-for="c in categories" :key="c.category" :title="strings.widgets.categories[c.category]">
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
        </FormGroup>
    </div>
</template>
