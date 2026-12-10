<script setup lang="ts">
import {strings} from '@/strings'
import {DEFAULT_COLOR} from '@/dashboard/colors'

import ColorField from './ColorField.vue'
import {configRef} from './context'
import NumberField from './NumberField.vue'
import PortField from './PortField.vue'

const props = defineProps<{config: Record<string, unknown>}>()

const config = (): Record<string, unknown> => props.config
const portId = configRef(config, 'portId', '')
const min = configRef(config, 'min', 0)
const max = configRef(config, 'max', 100)
const increment = configRef(config, 'increment', 1)
const decColor = configRef(config, 'decColor', DEFAULT_COLOR)
const incColor = configRef(config, 'incColor', DEFAULT_COLOR)
</script>

<template>
    <UFormField :label="strings.widgets.port">
        <PortField v-model="portId" :filter="port => port.type === 'number'" />
    </UFormField>
    <div class="flex gap-4">
        <UFormField :label="strings.widgets.minimumValue" class="flex-1">
            <NumberField v-model="min" />
        </UFormField>
        <UFormField :label="strings.widgets.maximumValue" class="flex-1">
            <NumberField v-model="max" />
        </UFormField>
    </div>
    <UFormField :label="strings.widgets.incDec.increment">
        <NumberField v-model="increment" />
    </UFormField>
    <UFormField :label="strings.widgets.incDec.decreaseColor">
        <ColorField v-model="decColor" />
    </UFormField>
    <UFormField :label="strings.widgets.incDec.increaseColor">
        <ColorField v-model="incColor" />
    </UFormField>
</template>
