<script setup lang="ts">
// For BarChart and LineChart, which share most of their config.
import {computed, onMounted, watch} from 'vue'

import {useDataStore} from '@/stores/data'
import {strings} from '@/strings'
import {deepEqual} from '@/utils/deep-equal'
import {DEFAULT_COLOR} from '@/dashboard/colors'

import {BOOLEAN_INFOS, NUMBER_INFOS} from '../bar-chart'
import ColorField from './ColorField.vue'
import {groupsChoices, groupsFromKey, groupsKey, intervalChoices} from './chart-choices'
import {configRef} from './context'
import NumberField from './NumberField.vue'
import OptionalNumberField from './OptionalNumberField.vue'
import PortField from './PortField.vue'

const DEFAULT_GROUPS = {multiplier: 24, unit: 'hour'}
const DEFAULT_INTERVAL = 86400

const props = defineProps<{config: Record<string, unknown>, kind: 'bar' | 'line'}>()

const data = useDataStore()
const config = (): Record<string, unknown> => props.config
const portId = configRef(config, 'portId', '')
const color = configRef(config, 'color', DEFAULT_COLOR)
const timeInterval = configRef(config, 'timeInterval', DEFAULT_INTERVAL)
const unit = configRef(config, 'unit', '')
const multiplier = configRef(config, 'multiplier', 1)
const decimals = configRef(config, 'decimals', 1)
const inverted = configRef(config, 'inverted', false)
const smoothLevel = configRef(config, 'smoothLevel', 0)
const fillArea = configRef(config, 'fillArea', false)
const showDataPoints = configRef(config, 'showDataPoints', false)

// Like the old form: anything but a known number port counts as boolean.
const isNumber = computed(() => data.ports[portId.value]?.type === 'number')
const bar = computed(() => props.kind === 'bar')

const infoItems = computed(() => (isNumber.value ? NUMBER_INFOS : BOOLEAN_INFOS)
    .map(value => ({value, label: strings.widgets.chart.barInfo[value]!})))
const barInfo = computed({
    get: () => {
        const stored = config().barInfo
        return infoItems.value.find(i => i.value === stored)?.value ?? infoItems.value[isNumber.value ? 3 : 1]!.value
    },
    set: (value: string) => {
        config().barInfo = value
    }
})
const groupsItems = groupsChoices()
const groups = computed({
    get: () => {
        const stored = config().timeGroups as {multiplier?: number, unit?: string} | undefined
        const key = stored ? groupsKey(stored as {multiplier: number, unit: string}) : ''
        return groupsItems.some(i => i.value === key) ? key : groupsKey(DEFAULT_GROUPS)
    },
    set: (key: string) => {
        config().timeGroups = groupsFromKey(key) ?? DEFAULT_GROUPS
    }
})
const intervalItems = intervalChoices()
const smoothItems = strings.widgets.chart.smooth.map((label, value) => ({value, label}))

function limit(key: 'min' | 'max') {
    return computed({
        get: () => typeof config()[key] === 'number' ? config()[key] as number : null,
        set: (value: number | null) => {
            config()[key] = value
        }
    })
}
const min = limit('min')
const max = limit('max')

// Only real changes are written, as any write saves the dashboard.
function store(key: string, value: unknown): void {
    if (!deepEqual(config()[key], value)) {
        config()[key] = value
    }
}

// The old UI needs these stored; the defaults shown must be in the config too.
function storeDefaults(): void {
    if (bar.value) {
        store('timeGroups', groupsFromKey(groups.value))
        store('barInfo', barInfo.value)
    }
    else {
        store('timeInterval', timeInterval.value)
    }
}

onMounted(storeDefaults)
// A port of another type has other bar information.
watch(isNumber, () => {
    if (bar.value) {
        store('barInfo', barInfo.value)
    }
})
</script>

<template>
    <UFormField :label="strings.widgets.port">
        <PortField v-model="portId" />
    </UFormField>
    <UFormField :label="strings.widgets.color">
        <ColorField v-model="color" />
    </UFormField>
    <UFormField v-if="bar" :label="strings.widgets.chart.barInformation">
        <USelect
            v-model="barInfo"
            :items="infoItems"
            class="w-full"
            data-testid="bar-info"
        />
    </UFormField>
    <UFormField v-if="bar" :label="strings.widgets.chart.timeGroups">
        <USelect
            v-model="groups"
            :items="groupsItems"
            class="w-full"
            data-testid="time-groups"
        />
    </UFormField>
    <UFormField v-else :label="strings.widgets.chart.timeInterval">
        <USelect
            v-model="timeInterval"
            :items="intervalItems"
            class="w-full"
            data-testid="time-interval"
        />
    </UFormField>
    <template v-if="isNumber">
        <div class="flex gap-4">
            <UFormField
                :label="strings.widgets.minimumValue"
                :help="strings.widgets.chart.minHelp"
                class="flex-1"
            >
                <OptionalNumberField v-model="min" />
            </UFormField>
            <UFormField
                :label="strings.widgets.maximumValue"
                :help="strings.widgets.chart.maxHelp"
                class="flex-1"
            >
                <OptionalNumberField v-model="max" />
            </UFormField>
        </div>
        <UFormField :label="strings.widgets.unit">
            <UInput
                v-model="unit"
                :maxlength="16"
                class="w-full"
            />
        </UFormField>
        <UFormField :label="strings.widgets.chart.multiplier" :help="strings.widgets.chart.multiplierHelp">
            <NumberField v-model="multiplier" />
        </UFormField>
        <UFormField :label="strings.widgets.decimals">
            <NumberField
                v-model="decimals"
                :min="0"
                :max="10"
                :step="1"
            />
        </UFormField>
        <UFormField v-if="!bar" :label="strings.widgets.chart.smoothing">
            <USelect
                v-model="smoothLevel"
                :items="smoothItems"
                class="w-full"
            />
        </UFormField>
    </template>
    <USwitch
        v-else
        v-model="inverted"
        :label="strings.widgets.chart.inverted"
    />
    <template v-if="!bar">
        <USwitch v-model="fillArea" :label="strings.widgets.chart.fillArea" />
        <USwitch v-model="showDataPoints" :label="strings.widgets.chart.showDataPoints" />
    </template>
</template>
