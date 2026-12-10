<script setup lang="ts">
import {computed, watch} from 'vue'

import type {PortValue} from '@/api/types'
import {useDataStore} from '@/stores/data'
import {strings} from '@/strings'
import {DEFAULT_COLOR} from '@/dashboard/colors'

import ColorField from './ColorField.vue'
import {configRef} from './context'
import ListField from './ListField.vue'
import {appendRow, removeAt, replaceAt, valueBounds} from './lists'
import NumberField from './NumberField.vue'
import PortField from './PortField.vue'
import {MIN_REPEAT_COUNT, repeatCountFor, repeatState} from './repeat'

interface Step {
    value: PortValue
    delay: number
}

const MAX_STEPS = 100

const props = defineProps<{config: Record<string, unknown>}>()

const data = useDataStore()
const config = (): Record<string, unknown> => props.config
const color = configRef(config, 'color', DEFAULT_COLOR)
const portId = configRef(config, 'portId', '')
const repeatCount = configRef<number>(config, 'repeatCount', 1)
const port = computed(() => data.ports[portId.value])
const isNumber = computed(() => port.value?.type === 'number')
const bounds = computed(() => valueBounds(port.value))
const repeat = computed({
    get: () => repeatState(repeatCount.value).repeat,
    set: (on: boolean) => {
        repeatCount.value = repeatCountFor(on, false, MIN_REPEAT_COUNT)
    }
})
const forever = computed({
    get: () => repeatState(repeatCount.value).forever,
    set: (on: boolean) => {
        repeatCount.value = repeatCountFor(true, on, MIN_REPEAT_COUNT)
    }
})

function coerce(value: unknown): PortValue {
    return isNumber.value ? (typeof value === 'number' ? value : 0) : Boolean(value)
}

const steps = computed<Step[]>(() => {
    const values = Array.isArray(config().values) ? config().values as unknown[] : []
    const delays = Array.isArray(config().delays) ? config().delays as unknown[] : []
    return values.map((value, i) => ({
        value: coerce(value),
        delay: typeof delays[i] === 'number' ? delays[i] : 1000
    }))
})

function write(rows: Step[]): void {
    config().values = rows.map(r => coerce(r.value))
    config().delays = rows.map(r => r.delay)
}

// Another port type needs another kind of value.
watch(isNumber, () => {
    if (steps.value.length) {
        write(steps.value)
    }
})
</script>

<template>
    <UFormField :label="strings.widgets.color">
        <ColorField v-model="color" />
    </UFormField>
    <UFormField :label="strings.widgets.port">
        <PortField v-model="portId" />
    </UFormField>
    <USwitch v-model="repeat" :label="strings.widgets.sequence.repeat" />
    <USwitch
        v-if="repeat"
        v-model="forever"
        :label="strings.widgets.sequence.repeatForever"
    />
    <UFormField v-if="repeat && !forever" :label="strings.widgets.sequence.repeatCount">
        <NumberField
            v-model="repeatCount"
            :min="MIN_REPEAT_COUNT"
            :max="65535"
            :step="1"
        />
    </UFormField>
    <ListField
        :rows="steps"
        :item-label="strings.widgets.sequence.step"
        :max="MAX_STEPS"
        @add="write(appendRow(steps, {value: coerce(false), delay: 1000}, MAX_STEPS))"
        @remove="write(removeAt(steps, $event))"
    >
        <template #default="{row, index}">
            <UFormField v-if="isNumber" :label="strings.widgets.value">
                <NumberField
                    :model-value="Number(row.value)"
                    v-bind="bounds"
                    @update:model-value="write(replaceAt(steps, index, {value: $event}))"
                />
            </UFormField>
            <USwitch
                v-else
                :model-value="Boolean(row.value)"
                :label="strings.widgets.value"
                @update:model-value="write(replaceAt(steps, index, {value: $event === true}))"
            />
            <UFormField :label="strings.widgets.delay">
                <NumberField
                    :model-value="row.delay"
                    :min="1"
                    :max="60000"
                    :step="1"
                    @update:model-value="write(replaceAt(steps, index, {delay: $event}))"
                />
            </UFormField>
        </template>
    </ListField>
</template>
