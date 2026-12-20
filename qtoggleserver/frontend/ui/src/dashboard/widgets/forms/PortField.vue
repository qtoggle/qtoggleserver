<script setup lang="ts">
import {computed, inject, ref} from 'vue'

import type {Port} from '@/api/types'
import {config as serverConfig} from '@/config'
import {useDataStore} from '@/stores/data'
import {portPath} from '@/ports/ports'
import {strings} from '@/strings'
import {searchRegExp} from '@/utils/search'

import {PORT_PICKED} from './context'
import {portChoices} from './port-choices'

const props = defineProps<{filter?: (port: Port) => boolean}>()
const model = defineModel<string>({required: true})

const data = useDataStore()
const portPicked = inject(PORT_PICKED, undefined)
const search = ref('')

const choices = computed(() => {
    const all = portChoices(Object.values(data.ports), data.slaves, data.mainDevice, serverConfig.slaves_enabled,
        data.settings, props.filter)
    // A port that is gone, or no longer passes the filter, still shows by its id.
    if (model.value && !all.some(c => c.value === model.value)) {
        all.unshift({value: model.value, label: model.value, device: '', phrase: model.value})
    }
    const re = searchRegExp(search.value)
    return re ? all.filter(c => re.test(c.phrase)) : all
})

// Only for a port that exists; one that is gone has no page.
const portLink = computed(() => model.value && data.ports[model.value]
    ? portPath(model.value, data.slaves, data.mainDevice?.name ?? '')
    : null)

function pick(id: string): void {
    model.value = id
    const port = data.ports[id]
    if (port) {
        portPicked?.(port)
    }
}
</script>

<template>
    <div class="flex flex-col gap-1">
        <USelectMenu
            v-model:search-term="search"
            :model-value="model || undefined"
            :items="choices"
            value-key="value"
            description-key="device"
            :placeholder="strings.widgets.pickPort"
            ignore-filter
            class="w-full"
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
