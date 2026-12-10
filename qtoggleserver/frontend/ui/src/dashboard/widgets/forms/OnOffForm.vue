<script setup lang="ts">
// For OnOffButton and OnOffIndicator, which share their config.
import {computed, onMounted} from 'vue'

import type {Port} from '@/api/types'
import {useDataStore} from '@/stores/data'
import {strings} from '@/strings'
import {DEFAULT_COLOR} from '@/dashboard/colors'

import ColorField from './ColorField.vue'
import {configRef} from './context'
import NumberField from './NumberField.vue'
import PortField from './PortField.vue'

const props = defineProps<{config: Record<string, unknown>, portFilter?: (port: Port) => boolean}>()

const data = useDataStore()
const config = (): Record<string, unknown> => props.config
const color = configRef(config, 'color', DEFAULT_COLOR)
const portId = configRef(config, 'portId', '')
const inverted = configRef(config, 'inverted', false)
const offValue = configRef(config, 'offValue', 0)
const onValue = configRef(config, 'onValue', 1)
const isNumber = computed(() => data.ports[portId.value]?.type === 'number')

// The old UI reads missing values as "not the other one", so the defaults shown must be in the config too.
onMounted(() => {
    if (config().offValue === undefined) {
        config().offValue = 0
    }
    if (config().onValue === undefined) {
        config().onValue = 1
    }
})
</script>

<template>
    <UFormField :label="strings.widgets.color">
        <ColorField v-model="color" />
    </UFormField>
    <UFormField :label="strings.widgets.port">
        <PortField v-model="portId" :filter="portFilter" />
    </UFormField>
    <div v-if="isNumber" class="flex gap-4">
        <UFormField :label="strings.widgets.offValue" class="flex-1">
            <NumberField v-model="offValue" data-testid="off-value" />
        </UFormField>
        <UFormField :label="strings.widgets.onValue" class="flex-1">
            <NumberField v-model="onValue" data-testid="on-value" />
        </UFormField>
    </div>
    <USwitch
        v-else
        v-model="inverted"
        :label="strings.widgets.invertedLogic"
        data-testid="inverted"
    />
</template>
