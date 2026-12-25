<script setup lang="ts">
import {computed, inject} from 'vue'

import type {Port} from '@/api/types'
import ChoiceSelect from '@/components/attrdefs/ChoiceSelect.vue'
import {useDataStore} from '@/stores/data'
import {usePortChoices} from '@/ports/port-choices'
import {portPath} from '@/ports/ports'
import {strings} from '@/strings'

import {PORT_PICKED} from './context'

const props = defineProps<{filter?: (port: Port) => boolean}>()
const model = defineModel<string>({required: true})

const data = useDataStore()
const portPicked = inject(PORT_PICKED, undefined)
const portChoices = usePortChoices(port => props.filter?.(port) ?? true)

const choices = computed(() => {
    // A port that is gone, or no longer passes the filter, still shows by its id.
    const known = !model.value || portChoices.value.some(c => c.value === model.value)

    return known ? portChoices.value : [{value: model.value, label: model.value}, ...portChoices.value]
})

// Only for a port that exists; one that is gone has no page.
const portLink = computed(() => model.value && data.ports[model.value]
    ? portPath(model.value, data.slaves, data.mainDevice?.name ?? '')
    : null)

function pick(value: string | number | undefined): void {
    const id = String(value ?? '')
    model.value = id
    const port = data.ports[id]
    if (port) {
        portPicked?.(port)
    }
}
</script>

<template>
    <div class="flex flex-col gap-1">
        <ChoiceSelect
            :model-value="model || undefined"
            :items="choices"
            :placeholder="strings.widgets.pickPort"
            data-testid="port-field"
            @update:model-value="pick"
        />
        <UButton
            v-if="portLink"
            :to="portLink"
            :label="strings.widgets.openPort"
            icon="i-bi-box-arrow-up-right"
            variant="link"
            size="xs"
            class="self-start px-0"
            data-testid="port-link"
        />
    </div>
</template>
