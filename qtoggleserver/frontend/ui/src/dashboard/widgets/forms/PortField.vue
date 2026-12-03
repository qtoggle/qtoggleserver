<script setup lang="ts">
import {computed, inject, ref} from 'vue'

import type {Port} from '@/api/types'
import {config as serverConfig} from '@/config'
import {useDataStore} from '@/stores/data'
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
        props.filter)
    // A port that is gone, or no longer passes the filter, still shows by its id.
    if (model.value && !all.some(c => c.value === model.value)) {
        all.unshift({value: model.value, label: model.value, device: '', phrase: model.value})
    }
    const re = searchRegExp(search.value)
    return re ? all.filter(c => re.test(c.phrase)) : all
})

function pick(id: string): void {
    model.value = id
    const port = data.ports[id]
    if (port) {
        portPicked?.(port)
    }
}
</script>

<template>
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
</template>
