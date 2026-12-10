<script setup lang="ts">
import {computed, provide} from 'vue'

import type {Port} from '@/api/types'
import {strings} from '@/strings'
import {DEFAULT_COLOR} from '@/dashboard/colors'

import {MAX_PORTS} from '../pie-chart'
import ColorField from './ColorField.vue'
import {configRef, PORT_PICKED} from './context'
import ListField from './ListField.vue'
import {appendRow, paletteColor, removeAt, replaceAt} from './lists'
import NumberField from './NumberField.vue'
import PortField from './PortField.vue'

interface Row {
    portId: string
    label: string
    color: string
}

const props = defineProps<{config: Record<string, unknown>}>()

const config = (): Record<string, unknown> => props.config
const max = configRef(config, 'max', 100)
const unit = configRef(config, 'unit', '')
const multiplier = configRef(config, 'multiplier', 1)
const decimals = configRef(config, 'decimals', 0)
const showTotal = configRef(config, 'showTotal', true)
const showLegend = configRef(config, 'showLegend', true)

function list(key: string): unknown[] {
    return Array.isArray(config()[key]) ? config()[key] as unknown[] : []
}

// A chart needs at least one port, so an empty config shows one empty row.
const rows = computed<Row[]>(() => {
    const ids = list('portIds')
    const labels = list('labels')
    const colors = list('colors')
    if (!ids.length) {
        return [{portId: '', label: '', color: ''}]
    }
    return ids.map((id, i) => ({
        portId: typeof id === 'string' ? id : '',
        label: typeof labels[i] === 'string' ? labels[i] : '',
        color: typeof colors[i] === 'string' ? colors[i] : ''
    }))
})

function write(rows: Row[]): void {
    config().portIds = rows.map(r => r.portId)
    config().labels = rows.map(r => r.label)
    config().colors = rows.map(r => r.color)
}

// Unlike other widgets, picking a port never changes the widget label. It fills empty row labels, the unit and max.
provide(PORT_PICKED, (port: Port) => {
    write(rows.value.map(r => r.portId === port.id && !r.label ? {...r, label: port.display_name || port.id} : r))
    config().unit = port.unit ?? ''
    if (port.max != null) {
        config().max = port.max
    }
})
</script>

<template>
    <UFormField v-if="rows.length === 1" :label="strings.widgets.maximumValue" :help="strings.widgets.chart.maxHelpPie">
        <NumberField v-model="max" />
    </UFormField>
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
    <USwitch v-model="showTotal" :label="strings.widgets.chart.showTotal" />
    <USwitch v-model="showLegend" :label="strings.widgets.chart.showLegend" />
    <ListField
        :rows="rows"
        :item-label="strings.widgets.chart.port"
        :min="1"
        :max="MAX_PORTS"
        @add="write(appendRow(rows, {portId: '', label: '', color: paletteColor(rows.length)}, MAX_PORTS))"
        @remove="write(removeAt(rows, $event, 1))"
    >
        <template #default="{row, index}">
            <UFormField :label="strings.widgets.port">
                <PortField
                    :model-value="row.portId"
                    :filter="port => port.type === 'number'"
                    @update:model-value="write(replaceAt(rows, index, {portId: $event}))"
                />
            </UFormField>
            <UFormField :label="strings.widgets.label">
                <UInput
                    :model-value="row.label"
                    class="w-full"
                    @update:model-value="write(replaceAt(rows, index, {label: String($event)}))"
                />
            </UFormField>
            <UFormField :label="strings.widgets.color">
                <ColorField
                    :model-value="row.color || DEFAULT_COLOR"
                    @update:model-value="write(replaceAt(rows, index, {color: $event}))"
                />
            </UFormField>
        </template>
    </ListField>
</template>
