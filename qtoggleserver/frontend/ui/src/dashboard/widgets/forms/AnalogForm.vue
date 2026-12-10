<script setup lang="ts">
// For Slider, ProgressBar and MultiValueSlider, which share their config.
import {computed} from 'vue'

import {useDataStore} from '@/stores/data'
import {strings} from '@/strings'
import {DEFAULT_COLOR} from '@/dashboard/colors'

import ColorField from './ColorField.vue'
import {configRef} from './context'
import ListField from './ListField.vue'
import {appendRow, paletteColor, removeAt, replaceAt, spreadValues, valueBounds} from './lists'
import NumberField from './NumberField.vue'
import PortField from './PortField.vue'

interface Tick {
    value: number
    label: string
    color: string
}

const MIN_TICKS = 2
const MAX_TICKS = 500

/** `readonly` is the ProgressBar; `ticksOnly` is the MultiValueSlider, which always has custom ticks. */
const props = defineProps<{config: Record<string, unknown>, readonly?: boolean, ticksOnly?: boolean}>()

const data = useDataStore()
const config = (): Record<string, unknown> => props.config
const portId = configRef(config, 'portId', '')
const min = configRef(config, 'min', 0)
const max = configRef(config, 'max', 100)
const minColor = configRef(config, 'minColor', '@gray-color')
const maxColor = configRef(config, 'maxColor', DEFAULT_COLOR)
const negativeProgress = configRef(config, 'negativeProgress', false)
const displayValue = configRef(config, 'displayValue', true)
const displayUnit = configRef(config, 'displayUnit', true)
const unit = configRef(config, 'unit', '')
const decimals = configRef(config, 'decimals', 0)
const snap = configRef<string>(config, 'snap', 'none')
const displayTicks = configRef(config, 'displayTicks', false)
const displayTicksUnits = configRef(config, 'displayTicksUnits', false)
const colorTicks = configRef(config, 'colorTicks', false)
const ticksStep = configRef(config, 'ticksStep', 1)
const ticksCount = configRef(config, 'ticksCount', 0)

const bounds = computed(() => valueBounds(data.ports[portId.value]))
const snapItems: {value: string, label: string}[] = (['none', 'loose', 'strict'] as const)
    .map(value => ({value, label: strings.widgets.analog.snap[value]}))

const ticks = computed<Tick[]>(() => {
    const list = Array.isArray(config().customTicks) ? config().customTicks as Partial<Tick>[] : []
    return list.filter(t => typeof t?.value === 'number').map(t => ({
        value: t.value!,
        label: typeof t.label === 'string' ? t.label : '',
        color: typeof t.color === 'string' ? t.color : DEFAULT_COLOR
    }))
})
const customTicks = computed({
    get: () => ticks.value.length > 0,
    set: (on: boolean) => {
        const count = Math.min(MAX_TICKS, Math.max(MIN_TICKS, ticksCount.value))
        writeTicks(on
            ? spreadValues(min.value, max.value, count).map((value, i) =>
                    ({value, label: String(Number(value.toFixed(2))), color: paletteColor(i)}))
            : [])
    }
})

const hasTicks = computed(() => displayTicks.value || !props.readonly || props.ticksOnly)
const hasCustomTicks = computed(() => customTicks.value || props.ticksOnly)
const showValueFields = computed(() => displayValue.value && !hasCustomTicks.value)
const showTickFields = computed(() => displayTicks.value && !hasCustomTicks.value)
const showUnit = computed(() => (showValueFields.value && displayUnit.value) ||
    (showTickFields.value && displayTicksUnits.value))

function writeTicks(list: Tick[]): void {
    config().customTicks = list.map(t => props.ticksOnly ? t : {value: t.value, label: t.label})
    if (list.length) {
        config().ticksCount = list.length
    }
}

function newTick(): Tick {
    const value = (ticks.value.at(-1)?.value ?? -1) + 1
    return {value, label: String(value), color: paletteColor(ticks.value.length)}
}
</script>

<template>
    <UFormField :label="strings.widgets.port">
        <PortField v-model="portId" />
    </UFormField>
    <template v-if="!ticksOnly">
        <div class="flex gap-4">
            <UFormField :label="strings.widgets.minimumValue" class="flex-1">
                <NumberField v-model="min" />
            </UFormField>
            <UFormField :label="strings.widgets.maximumValue" class="flex-1">
                <NumberField v-model="max" />
            </UFormField>
        </div>
        <div class="flex gap-4">
            <UFormField :label="strings.widgets.minimumColor" class="flex-1">
                <ColorField v-model="minColor" />
            </UFormField>
            <UFormField :label="strings.widgets.maximumColor" class="flex-1">
                <ColorField v-model="maxColor" />
            </UFormField>
        </div>
    </template>
    <USwitch
        v-else
        v-model="negativeProgress"
        :label="strings.widgets.analog.negativeProgress"
        :description="strings.widgets.analog.negativeProgressHelp"
    />
    <USwitch v-model="displayValue" :label="strings.widgets.analog.displayValue" />
    <USwitch
        v-if="showValueFields"
        v-model="displayUnit"
        :label="strings.widgets.textIndicator.displayUnit"
    />
    <UFormField v-if="showUnit" :label="strings.widgets.unit">
        <UInput
            v-model="unit"
            :maxlength="16"
            class="w-full"
        />
    </UFormField>
    <UFormField v-if="showValueFields || showTickFields" :label="strings.widgets.decimals">
        <NumberField
            v-model="decimals"
            :min="0"
            :max="10"
            :step="1"
        />
    </UFormField>
    <UFormField v-if="!ticksOnly && !readonly" :label="strings.widgets.analog.snapping">
        <USelect
            v-model="snap"
            :items="snapItems"
            class="w-full"
        />
    </UFormField>
    <USwitch v-model="displayTicks" :label="strings.widgets.analog.displayTicks" />
    <template v-if="displayTicks">
        <USwitch
            v-if="!hasCustomTicks"
            v-model="displayTicksUnits"
            :label="strings.widgets.analog.displayTicksUnits"
        />
        <USwitch v-model="colorTicks" :label="strings.widgets.analog.colorTicks" />
        <UFormField v-if="!ticksOnly" :label="strings.widgets.analog.ticksStep">
            <NumberField
                v-model="ticksStep"
                :min="1"
                :max="10"
                :step="1"
            />
        </UFormField>
    </template>
    <UFormField v-if="hasTicks && !hasCustomTicks" :label="strings.widgets.analog.ticks">
        <NumberField
            v-model="ticksCount"
            :min="MIN_TICKS"
            :max="MAX_TICKS"
            :step="1"
        />
    </UFormField>
    <USwitch
        v-if="hasTicks && !ticksOnly"
        v-model="customTicks"
        :label="strings.widgets.analog.customTicks"
        data-testid="custom-ticks"
    />
    <ListField
        v-if="hasTicks && hasCustomTicks"
        :rows="ticks"
        :item-label="strings.widgets.analog.tick"
        :min="MIN_TICKS"
        :max="MAX_TICKS"
        @add="writeTicks(appendRow(ticks, newTick(), MAX_TICKS))"
        @remove="writeTicks(removeAt(ticks, $event, MIN_TICKS))"
    >
        <template #default="{row, index}">
            <UFormField :label="strings.widgets.value">
                <NumberField
                    :model-value="row.value"
                    v-bind="bounds"
                    @update:model-value="writeTicks(replaceAt(ticks, index, {value: $event}))"
                />
            </UFormField>
            <UFormField :label="strings.widgets.analog.tickLabel">
                <UInput
                    :model-value="row.label"
                    class="w-full"
                    @update:model-value="writeTicks(replaceAt(ticks, index, {label: String($event)}))"
                />
            </UFormField>
            <UFormField v-if="ticksOnly" :label="strings.widgets.analog.tickColor">
                <ColorField
                    :model-value="row.color"
                    @update:model-value="writeTicks(replaceAt(ticks, index, {color: $event}))"
                />
            </UFormField>
        </template>
    </ListField>
</template>
