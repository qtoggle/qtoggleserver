<script setup lang="ts">
import {computed} from 'vue'

import {choiceItems, fieldKind, hasOwnNull, innerDef, notSetLabel, sliderTicks} from '@/attrdefs/build'
import type {UnionValue} from '@/attrdefs/nested'
import {isMasked, variantDefs} from '@/attrdefs/nested'
import type {Attrdef} from '@/attrdefs/types'
import SegmentedControl from '@/components/SegmentedControl.vue'
import OptionalNumberField from '@/dashboard/widgets/forms/OptionalNumberField.vue'
import {strings} from '@/strings'

import ChoiceSelect from './ChoiceSelect.vue'
import ComboField from './ComboField.vue'
import UnionPicker from './UnionPicker.vue'

defineOptions({inheritAttrs: false})

/** The input that edits a simple value, without its label. */
const props = defineProps<{
    name: string
    def: Attrdef
    /** Read by screen readers where the input has no visible label of its own. */
    label: string
    /** The value may be missing, so choices and switches can also be "Not Set", or the default. */
    clearable?: boolean
}>()
const model = defineModel<unknown>({required: true})

const NOT_SET = '__not_set__'
const NONE = '__none__'
const YES = '__yes__'
const NO = '__no__'

const kind = computed(() => fieldKind(props.def))
/** An empty field gives this. */
const emptied = computed(() => (props.clearable ? undefined : null))
const offersNull = computed(() => (props.clearable ? hasOwnNull(props.def, true) : !!props.def.nullable))
/** The choices that stand for no value. */
const emptyItems = computed(() => [
    ...(props.clearable ? [{label: notSetLabel(props.def), value: NOT_SET}] : []),
    ...(offersNull.value ? [{label: strings.attrdefs.nested.none, value: NONE}] : [])
])
const items = computed(() => [...emptyItems.value, ...choiceItems(props.def)])
const yesNoItems = computed(() => [
    ...emptyItems.value, {label: strings.attrdefs.yes, value: YES}, {label: strings.attrdefs.no, value: NO}
])
const placeholder = computed(() => {
    if (offersNull.value && model.value === null) {
        return strings.attrdefs.nested.none
    }

    return props.def.placeholder ?? (props.clearable && props.def.default != null ? notSetLabel(props.def) : undefined)
})
const onOffItems = [
    {value: false, label: strings.attrdefs.off},
    {value: true, label: strings.attrdefs.on}
]
const ticks = computed(() => sliderTicks(props.def))

const numberModel = computed({
    get: () => (typeof model.value === 'number' ? model.value : null),
    set: (value: number | null) => {
        model.value = value ?? emptied.value
    }
})
const textModel = computed({
    get: () => (typeof model.value === 'string' ? model.value : ''),
    set: (value: string) => {
        model.value = value || !(props.clearable || props.def.nullable) ? value : emptied.value
    }
})
/** The choice that stands for the value when there is none. */
const emptyChoice = computed(() => (
    model.value === null && offersNull.value ? NONE : props.clearable ? NOT_SET : undefined
))
const choiceModel = computed({
    get: () => (model.value ?? emptyChoice.value) as string | number | undefined,
    set: (value: string | number | undefined) => {
        model.value = value === NOT_SET ? undefined : value === NONE ? null : value
    }
})
/** A value that is not among the choices still shows, so that the user knows what is wrong. */
const choicePlaceholder = computed(() => (model.value == null ? strings.attrdefs.choose : String(model.value)))
const boolModel = computed({
    get: () => !!model.value,
    set: (value: boolean) => {
        model.value = value
    }
})
const yesNoModel = computed({
    get: () => (model.value == null ? emptyChoice.value : model.value ? YES : NO),
    set: (value: string | number | undefined) => {
        model.value = value === NOT_SET ? undefined : value === NONE ? null : value === YES
    }
})

const union = computed(() => model.value as UnionValue | null | undefined)
const variantDef = computed(() => {
    const variant = union.value && variantDefs(props.def)[union.value.variant]

    return variant && innerDef(variant, true)
})

/** Typing replaces the whole mask, rather than adding to it. */
function selectMask(event: FocusEvent): void {
    if (isMasked(props.def, model.value) && event.target instanceof HTMLInputElement) {
        event.target.select()
    }
}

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
    <div v-if="kind === 'union'" class="flex items-center gap-2">
        <UnionPicker
            class="w-28 shrink-0"
            narrow
            :def="def"
            :label="label"
            :clearable="clearable"
            :model-value="union"
            @update:model-value="model = $event"
        />
        <div v-if="union && variantDef" class="min-w-0 flex-1">
            <AttrdefInput
                :name="name"
                :def="variantDef"
                :label="label"
                :aria-label="label"
                :model-value="union.value"
                @update:model-value="model = {...union, value: $event}"
            />
        </div>
    </div>
    <ChoiceSelect
        v-else-if="kind === 'select'"
        v-bind="$attrs"
        v-model="choiceModel"
        :items="items"
        :placeholder="choicePlaceholder"
    />
    <ComboField
        v-else-if="kind === 'combo'"
        v-bind="$attrs"
        v-model="textModel"
        :items="items"
        :maxlength="def.maxLength"
    />
    <ChoiceSelect
        v-else-if="kind === 'checkbox' && (clearable || def.nullable)"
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
        :placeholder="placeholder"
        :step="def.step"
    />
    <UTextarea
        v-else-if="kind === 'textarea'"
        v-bind="$attrs"
        v-model="textModel"
        :rows="2"
        :placeholder="placeholder"
        autocomplete="off"
        autoresize
        class="w-full"
    />
    <UTextarea
        v-else-if="kind === 'json'"
        v-bind="$attrs"
        v-model="textModel"
        :rows="4"
        :placeholder="placeholder"
        autocomplete="off"
        spellcheck="false"
        autoresize
        class="w-full"
        :ui="{base: 'font-mono text-sm'}"
        :data-testid="`attr-${name}-json`"
    />
    <UInput
        v-else
        v-bind="$attrs"
        v-model="textModel"
        :type="kind === 'password' ? 'password' : 'text'"
        :maxlength="def.maxLength"
        :placeholder="placeholder"
        :autocomplete="kind === 'password' ? 'new-password' : 'off'"
        class="w-full"
        @focus="selectMask"
    />
</template>
