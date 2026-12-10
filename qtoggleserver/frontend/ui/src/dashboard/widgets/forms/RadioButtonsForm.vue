<script setup lang="ts">
import {computed} from 'vue'

import {useDataStore} from '@/stores/data'
import {strings} from '@/strings'
import {DEFAULT_COLOR} from '@/dashboard/colors'

import type {RadioButton} from '../radio-buttons'
import {radioButtons} from '../radio-buttons'
import ColorField from './ColorField.vue'
import {configRef} from './context'
import ListField from './ListField.vue'
import {appendRow, removeAt, replaceAt, valueBounds} from './lists'
import NumberField from './NumberField.vue'
import PortField from './PortField.vue'

const MIN_BUTTONS = 2
const MAX_BUTTONS = 20

const props = defineProps<{config: Record<string, unknown>}>()

const data = useDataStore()
const config = (): Record<string, unknown> => props.config
const portId = configRef(config, 'portId', '')
const normalColor = configRef(config, 'normalColor', '@gray-color')
const activeColor = configRef(config, 'activeColor', DEFAULT_COLOR)
const separateColors = configRef(config, 'separateColors', false)
const vertical = configRef(config, 'vertical', false)
const buttonSize = configRef(config, 'buttonSize', 1)
const bounds = computed(() => valueBounds(data.ports[portId.value]))
const buttons = computed(() => radioButtons(props.config))

function write(rows: RadioButton[]): void {
    config().values = rows.map(r => r.value)
    config().labels = rows.map(r => r.label)
    config().colors = rows.map(r => r.color)
}
</script>

<template>
    <UFormField :label="strings.widgets.port">
        <PortField v-model="portId" />
    </UFormField>
    <UFormField :label="strings.widgets.radio.normalColor">
        <ColorField v-model="normalColor" />
    </UFormField>
    <UFormField v-if="!separateColors" :label="strings.widgets.radio.activeColor">
        <ColorField v-model="activeColor" />
    </UFormField>
    <USwitch v-model="separateColors" :label="strings.widgets.radio.separateColors" />
    <USwitch v-model="vertical" :label="strings.widgets.radio.vertical" />
    <UFormField :label="strings.widgets.radio.buttonSize">
        <NumberField
            v-model="buttonSize"
            :min="1"
            :max="10"
            data-testid="radio-button-size"
        />
    </UFormField>
    <ListField
        :rows="buttons"
        :item-label="strings.widgets.radio.button"
        :min="MIN_BUTTONS"
        :max="MAX_BUTTONS"
        @add="write(appendRow(buttons, {value: (buttons.at(-1)?.value ?? -1) + 1, label: '', color: ''}, MAX_BUTTONS))"
        @remove="write(removeAt(buttons, $event, MIN_BUTTONS))"
    >
        <template #default="{row, index}">
            <UFormField :label="strings.widgets.value">
                <NumberField
                    :model-value="row.value"
                    v-bind="bounds"
                    @update:model-value="write(replaceAt(buttons, index, {value: $event}))"
                />
            </UFormField>
            <UFormField :label="strings.widgets.label">
                <UInput
                    :model-value="row.label"
                    class="w-full"
                    @update:model-value="write(replaceAt(buttons, index, {label: String($event)}))"
                />
            </UFormField>
            <UFormField v-if="separateColors" :label="strings.widgets.color">
                <ColorField
                    :model-value="row.color || DEFAULT_COLOR"
                    @update:model-value="write(replaceAt(buttons, index, {color: $event}))"
                />
            </UFormField>
        </template>
    </ListField>
</template>
