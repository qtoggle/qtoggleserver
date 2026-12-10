<script setup lang="ts">
import {computed} from 'vue'

import {useDataStore} from '@/stores/data'
import {strings} from '@/strings'
import {DEFAULT_COLOR} from '@/dashboard/colors'

import ColorField from './ColorField.vue'
import {configRef} from './context'
import NumberField from './NumberField.vue'
import PortField from './PortField.vue'

const props = defineProps<{config: Record<string, unknown>}>()

const data = useDataStore()
const config = (): Record<string, unknown> => props.config
const color = configRef(config, 'color', DEFAULT_COLOR)
const portId = configRef(config, 'portId', '')
const inverted = configRef(config, 'inverted', false)
const pressedValue = configRef(config, 'pressedValue', 1)
const releasedValue = configRef(config, 'releasedValue', 0)
const timeout = configRef(config, 'timeout', 1000)
const isNumber = computed(() => data.ports[portId.value]?.type === 'number')
</script>

<template>
    <UFormField :label="strings.widgets.color">
        <ColorField v-model="color" />
    </UFormField>
    <UFormField :label="strings.widgets.port">
        <PortField v-model="portId" :filter="port => port.writable" />
    </UFormField>
    <div v-if="isNumber" class="flex gap-4">
        <UFormField :label="strings.widgets.pressedValue" class="flex-1">
            <NumberField v-model="pressedValue" />
        </UFormField>
        <UFormField :label="strings.widgets.releasedValue" class="flex-1">
            <NumberField v-model="releasedValue" />
        </UFormField>
    </div>
    <USwitch v-else v-model="inverted" :label="strings.widgets.invertedLogic" />
    <UFormField :label="strings.widgets.releaseTimeout" :help="strings.widgets.releaseTimeoutHelp">
        <NumberField
            v-model="timeout"
            :min="0"
            :max="10000"
            :step="100"
        />
    </UFormField>
</template>
