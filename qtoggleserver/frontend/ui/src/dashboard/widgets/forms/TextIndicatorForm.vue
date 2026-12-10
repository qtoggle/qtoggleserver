<script setup lang="ts">
import {computed} from 'vue'

import {useDataStore} from '@/stores/data'
import {strings} from '@/strings'
import {DEFAULT_COLOR} from '@/dashboard/colors'

import ColorField from './ColorField.vue'
import {configRef} from './context'
import ListField from './ListField.vue'
import {appendRow, paletteColor, removeAt, replaceAt, valueBounds} from './lists'
import NumberField from './NumberField.vue'
import PortField from './PortField.vue'

interface CustomValue {
    value: number
    text: string
    color: string
}

const MIN_VALUES = 2
const MAX_VALUES = 50

const props = defineProps<{config: Record<string, unknown>}>()

const data = useDataStore()
const config = (): Record<string, unknown> => props.config
const portId = configRef(config, 'portId', '')
const falseText = configRef(config, 'falseText', 'Off')
const trueText = configRef(config, 'trueText', 'On')
const falseColor = configRef(config, 'falseColor', '@disabled-color')
const trueColor = configRef(config, 'trueColor', DEFAULT_COLOR)
const displayUnit = configRef(config, 'displayUnit', true)
const unit = configRef(config, 'unit', '')
const decimals = configRef(config, 'decimals', 0)
const color = configRef(config, 'color', DEFAULT_COLOR)
const size = configRef(config, 'size', 5)
const customText = configRef(config, 'customText', false)
const text = configRef(config, 'text', '{{value}}')

const port = computed(() => data.ports[portId.value])
// Like the old form: anything but a known number port counts as boolean.
const isNumber = computed(() => port.value?.type === 'number')
const bounds = computed(() => valueBounds(port.value))
const rows = computed<CustomValue[]>(() => {
    const list = Array.isArray(config().customValues) ? config().customValues as Partial<CustomValue>[] : []
    return list.map(v => ({
        value: typeof v?.value === 'number' ? v.value : 0,
        text: typeof v?.text === 'string' ? v.text : '',
        color: typeof v?.color === 'string' ? v.color : DEFAULT_COLOR
    }))
})
const customValues = computed({
    get: () => rows.value.length > 0,
    set: (on: boolean) => {
        const {min = 0, max = 1} = bounds.value
        write(on
            ? [{value: min, text: '', color: paletteColor(0)}, {value: max, text: '', color: paletteColor(1)}]
            : [])
    }
})
const showUnit = computed(() => !customText.value && !customValues.value)

function write(list: CustomValue[]): void {
    config().customValues = list
}

function newRow(): CustomValue {
    return {value: 0, text: '', color: paletteColor(rows.value.length)}
}
</script>

<template>
    <UFormField :label="strings.widgets.port">
        <PortField v-model="portId" />
    </UFormField>
    <template v-if="!isNumber">
        <div class="flex gap-4">
            <UFormField :label="strings.widgets.textIndicator.falseText" class="flex-1">
                <UInput v-model="falseText" class="w-full" />
            </UFormField>
            <UFormField :label="strings.widgets.textIndicator.trueText" class="flex-1">
                <UInput v-model="trueText" class="w-full" />
            </UFormField>
        </div>
        <div class="flex gap-4">
            <UFormField :label="strings.widgets.textIndicator.falseColor" class="flex-1">
                <ColorField v-model="falseColor" />
            </UFormField>
            <UFormField :label="strings.widgets.textIndicator.trueColor" class="flex-1">
                <ColorField v-model="trueColor" />
            </UFormField>
        </div>
    </template>
    <template v-else>
        <USwitch
            v-if="showUnit"
            v-model="displayUnit"
            :label="strings.widgets.textIndicator.displayUnit"
        />
        <UFormField v-if="showUnit && displayUnit" :label="strings.widgets.unit">
            <UInput
                v-model="unit"
                :maxlength="16"
                class="w-full"
            />
        </UFormField>
        <UFormField :label="strings.widgets.decimals">
            <NumberField
                v-model="decimals"
                :min="0"
                :max="10"
                :step="1"
            />
        </UFormField>
        <UFormField v-if="!customValues" :label="strings.widgets.color">
            <ColorField v-model="color" />
        </UFormField>
        <UFormField :label="strings.widgets.size">
            <USlider
                v-model="size"
                :min="1"
                :max="10"
                :step="1"
            />
        </UFormField>
        <USwitch
            v-if="!customValues"
            v-model="customText"
            :label="strings.widgets.textIndicator.customText"
        />
        <UFormField
            v-if="customText && !customValues"
            :label="strings.widgets.text"
            :help="strings.widgets.textIndicator.customTextHelp"
        >
            <UInput v-model="text" class="w-full" />
        </UFormField>
        <USwitch
            v-model="customValues"
            :label="strings.widgets.textIndicator.customValues"
            data-testid="custom-values"
        />
        <ListField
            v-if="customValues"
            :rows="rows"
            :item-label="strings.widgets.textIndicator.customValue"
            :min="MIN_VALUES"
            :max="MAX_VALUES"
            @add="write(appendRow(rows, newRow(), MAX_VALUES))"
            @remove="write(removeAt(rows, $event, MIN_VALUES))"
        >
            <template #default="{row, index}">
                <UFormField :label="strings.widgets.value">
                    <NumberField
                        :model-value="row.value"
                        v-bind="bounds"
                        @update:model-value="write(replaceAt(rows, index, {value: $event}))"
                    />
                </UFormField>
                <UFormField :label="strings.widgets.text">
                    <UInput
                        :model-value="row.text"
                        class="w-full"
                        @update:model-value="write(replaceAt(rows, index, {text: String($event)}))"
                    />
                </UFormField>
                <UFormField :label="strings.widgets.color">
                    <ColorField
                        :model-value="row.color"
                        @update:model-value="write(replaceAt(rows, index, {color: $event}))"
                    />
                </UFormField>
            </template>
        </ListField>
    </template>
</template>
