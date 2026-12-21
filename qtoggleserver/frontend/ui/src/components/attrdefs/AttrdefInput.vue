<script setup lang="ts">
import {computed} from 'vue'

import {choiceItems, fieldKind, sliderTicks} from '@/attrdefs/build'
import type {Attrdef} from '@/attrdefs/types'
import SegmentedControl from '@/components/SegmentedControl.vue'
import OptionalNumberField from '@/dashboard/widgets/forms/OptionalNumberField.vue'
import {strings} from '@/strings'

import ChoiceSelect from './ChoiceSelect.vue'
import ComboField from './ComboField.vue'

defineOptions({inheritAttrs: false})

/** The input that edits a simple value, without its label. */
const props = defineProps<{
    name: string
    def: Attrdef
    /** Read by screen readers where the input has no visible label of its own. */
    label: string
    /** The value may be missing, so choices and switches can also be "Not Set". */
    clearable?: boolean
}>()
const model = defineModel<unknown>({required: true})

const NOT_SET = '__not_set__'
const YES = '__yes__'
const NO = '__no__'

const kind = computed(() => fieldKind(props.def))
const notSetItem = {label: strings.attrdefs.nested.notSet, value: NOT_SET}
const items = computed(() => [...(props.clearable ? [notSetItem] : []), ...choiceItems(props.def)])
const yesNoItems = [
    notSetItem, {label: strings.attrdefs.yes, value: YES}, {label: strings.attrdefs.no, value: NO}
]
const onOffItems = [
    {value: false, label: strings.attrdefs.off},
    {value: true, label: strings.attrdefs.on}
]
const ticks = computed(() => sliderTicks(props.def))

const numberModel = computed({
    get: () => (typeof model.value === 'number' ? model.value : null),
    set: (value: number | null) => {
        model.value = value
    }
})
const textModel = computed({
    get: () => (typeof model.value === 'string' ? model.value : ''),
    set: (value: string) => {
        model.value = value
    }
})
const choiceModel = computed({
    get: () => (model.value ?? (props.clearable ? NOT_SET : undefined)) as string | number | undefined,
    set: (value: string | number | undefined) => {
        model.value = value === NOT_SET ? undefined : value
    }
})
const boolModel = computed({
    get: () => !!model.value,
    set: (value: boolean) => {
        model.value = value
    }
})
const yesNoModel = computed({
    get: () => (model.value == null ? NOT_SET : model.value ? YES : NO),
    set: (value: string | number | undefined) => {
        model.value = value === NOT_SET ? undefined : value === YES
    }
})

const tickIndex = computed(() => {
    if (typeof model.value !== 'number') {
        return 0
    }
    const value = model.value
    let best = 0
    ticks.value.forEach((tick, i) => {
        if (Math.abs(tick.value - value) < Math.abs((ticks.value[best]?.value ?? 0) - value)) {
            best = i
        }
    })

    return best
})

function setTick(index: number | number[] | undefined): void {
    const i = Array.isArray(index) ? index[0] : index
    const tick = i == null ? null : ticks.value[i]
    if (tick) {
        model.value = tick.value
    }
}
</script>

<template>
    <ChoiceSelect
        v-if="kind === 'select'"
        v-bind="$attrs"
        v-model="choiceModel"
        :items="items"
    />
    <ComboField
        v-else-if="kind === 'combo'"
        v-bind="$attrs"
        v-model="textModel"
        :items="items"
        :maxlength="def.maxLength"
    />
    <ChoiceSelect
        v-else-if="kind === 'checkbox' && clearable"
        v-bind="$attrs"
        v-model="yesNoModel"
        :items="yesNoItems"
    />
    <!-- An explicit label keeps reka from reading the label's `innerText`, which forces a layout per switch. -->
    <USwitch
        v-else-if="kind === 'checkbox'"
        v-bind="$attrs"
        v-model="boolModel"
        :aria-label="label"
    />
    <SegmentedControl
        v-else-if="kind === 'buttons'"
        v-bind="$attrs"
        :model-value="model as boolean"
        :items="onOffItems"
        :data-testid="`attr-${name}-buttons`"
        @update:model-value="model = $event"
    />
    <div v-else-if="kind === 'slider'" v-bind="$attrs" class="flex items-center gap-3">
        <USlider
            :model-value="tickIndex"
            :min="0"
            :max="Math.max(1, ticks.length - 1)"
            :step="1"
            class="flex-1"
            @update:model-value="setTick"
        />
        <span class="min-w-12 text-right text-sm tabular-nums" data-testid="slider-value">
            {{ ticks[tickIndex]?.label }}
        </span>
    </div>
    <OptionalNumberField
        v-else-if="kind === 'number'"
        v-bind="$attrs"
        v-model="numberModel"
        :step="def.step"
    />
    <UTextarea
        v-else-if="kind === 'textarea'"
        v-bind="$attrs"
        v-model="textModel"
        :rows="2"
        autocomplete="off"
        autoresize
        class="w-full"
    />
    <UInput
        v-else
        v-bind="$attrs"
        v-model="textModel"
        :type="kind === 'password' ? 'password' : 'text'"
        :maxlength="def.maxLength"
        :placeholder="def.placeholder"
        :autocomplete="kind === 'password' ? 'new-password' : 'off'"
        class="w-full"
    />
</template>
