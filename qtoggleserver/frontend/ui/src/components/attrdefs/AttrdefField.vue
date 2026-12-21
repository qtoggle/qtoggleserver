<script setup lang="ts">
import {computed} from 'vue'

import {attrLabel, choiceItems, fieldKind, needsText, sliderTicks} from '@/attrdefs/build'
import type {Attrdef} from '@/attrdefs/types'
import OptionalNumberField from '@/dashboard/widgets/forms/OptionalNumberField.vue'
import type {DotTone, Tone} from '@/devices/stats'
import {
    batteryTone, clampPercent, temperatureDot, temperatureText, usageTone, wifiLevel, wifiText
} from '@/devices/stats'
import {strings} from '@/strings'

import SegmentedControl from '@/components/SegmentedControl.vue'

import ChoiceSelect from './ChoiceSelect.vue'
import ComboField from './ComboField.vue'

const props = defineProps<{
    name: string
    def: Attrdef
    /** Shown instead of the definition's name. */
    label?: string
    error?: string | null
    warning?: string | null
}>()
const model = defineModel<unknown>({required: true})

const kind = computed(() => fieldKind(props.def))
// Lists and objects have no field to edit them yet.
const readonly = computed(() => !props.def.modifiable || kind.value === 'json')
// Short values sit beside their label, which keeps long forms short.
const compact = computed(() => (
    (readonly.value && !['flags', 'json'].includes(kind.value)) || kind.value === 'checkbox'
))
const items = computed(() => choiceItems(props.def))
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
    get: () => model.value as string | number,
    set: (value: string | number) => {
        model.value = value
    }
})
const boolModel = computed({
    get: () => !!model.value,
    set: (value: boolean) => {
        model.value = value
    }
})

// Full class names, so Tailwind can find them.
const BAR: Record<Tone, string> = {primary: 'bg-primary', warning: 'bg-warning', error: 'bg-error'}
const DOT: Record<DotTone, string> = {info: 'bg-info', success: 'bg-success', warning: 'bg-warning', error: 'bg-error'}
const BAR_HEIGHTS = ['h-1', 'h-1.5', 'h-2.5', 'h-3.5']
const WIFI_TONES: Tone[] = ['error', 'warning', 'primary', 'primary']

/** The meter of a read-only status number, or null when the device gives no number. */
const meter = computed(() => {
    const value = model.value
    if (kind.value !== 'meter' || typeof value !== 'number' || !Number.isFinite(value)) {
        return null
    }
    const percent = clampPercent(value)
    switch (props.def.meter) {
        case 'usage':
            return {text: `${Math.round(value)} %`, percent, tone: usageTone(percent)}
        case 'battery':
            return {text: `${Math.round(value)} %`, percent, tone: batteryTone(percent)}
        case 'temperature':
            return {text: `${temperatureText(value)} °C`, dot: temperatureDot(value)}
        default: {
            const level = wifiLevel(value)

            return {text: wifiText(value), bars: level + 1, tone: WIFI_TONES[level]}
        }
    }
})
const flags = computed(() => (Array.isArray(model.value) ? model.value.map(String) : []))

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

/** A read-only value shows its unit after it, since a hint would float in the middle of the row. */
const staticUnit = computed(() => (model.value == null || model.value === '' ? null : props.def.unit))

/** The unit hint never wraps. A compact field also lines its value up to the right. */
const formFieldUi = computed(() => ({
    hint: 'whitespace-nowrap',
    ...(compact.value ? {container: 'flex flex-col items-end text-right'} : {})
}))

/** The last word of the read-only text, which stays on one line with the unit. */
const staticTail = computed(() => {
    const text = String(staticText.value ?? '')
    const cut = text.search(/\S+$/)
    return {head: text.slice(0, cut), tail: text.slice(cut)}
})

/** A read-only field shows its value as text. */
const onOffItems = [
    {value: false, label: strings.attrdefs.off},
    {value: true, label: strings.attrdefs.on}
]

const staticText = computed(() => {
    const value = model.value
    if (value == null || value === '') {
        return strings.attrdefs.none
    }
    if (props.def.choices) {
        return items.value.find(item => item.value === value)?.label ?? String(value)
    }
    if (kind.value === 'buttons') {
        return value ? strings.attrdefs.on : strings.attrdefs.off
    }
    if (kind.value === 'checkbox') {
        return value ? strings.attrdefs.yes : strings.attrdefs.no
    }
    if (kind.value === 'json') {
        return JSON.stringify(value, null, 2)
    }

    return String(value)
})
</script>

<template>
    <UFormField
        :label="label ?? attrLabel(name, def)"
        :description="def.description"
        :hint="readonly || kind === 'meter' ? undefined : def.unit"
        :error="error || undefined"
        :required="needsText(def) && !readonly"
        :orientation="compact ? 'horizontal' : 'vertical'"
        :ui="formFieldUi"
        :data-testid="`attr-${name}`"
    >
        <div v-if="kind === 'flags'" class="flex flex-wrap gap-1">
            <UBadge
                v-for="flag in flags"
                :key="flag"
                :label="flag"
                color="neutral"
                variant="subtle"
            />
            <span v-if="!flags.length" class="text-sm text-muted">{{ strings.attrdefs.none }}</span>
        </div>
        <div
            v-else-if="readonly && meter"
            class="flex items-center justify-end gap-2 text-sm"
            data-static
        >
            <span
                v-if="meter.percent != null"
                class="h-1.5 w-24 shrink-0 overflow-hidden rounded-full bg-accented"
                data-testid="meter-bar"
            >
                <span
                    class="block h-full rounded-full transition-[width]"
                    :class="BAR[meter.tone!]"
                    :style="{width: `${meter.percent}%`}"
                />
            </span>
            <span v-if="meter.dot" class="flex w-24 shrink-0 justify-end">
                <span class="size-2 rounded-full" :class="DOT[meter.dot]" data-testid="meter-dot" />
            </span>
            <span v-if="meter.bars" class="flex w-24 shrink-0 justify-end">
                <span class="flex items-end gap-px" data-testid="meter-bars">
                    <span
                        v-for="n in 4"
                        :key="n"
                        class="w-[3px] rounded-[1px]"
                        :class="[BAR_HEIGHTS[n - 1], n <= meter.bars ? BAR[meter.tone!] : 'bg-accented']"
                    />
                </span>
            </span>
            <span class="min-w-16 text-right whitespace-nowrap tabular-nums" data-testid="meter-text">
                {{ meter.text }}
            </span>
        </div>
        <p v-else-if="readonly" class="whitespace-pre-wrap wrap-break-word text-sm" data-static>
            <template v-if="staticUnit">
                {{ staticTail.head }}<span class="whitespace-nowrap">
                    {{ staticTail.tail }}<span class="text-muted">{{ `\u00a0${staticUnit}` }}</span>
                </span>
            </template>
            <template v-else>
                {{ staticText }}
            </template>
        </p>
        <ChoiceSelect
            v-else-if="kind === 'select'"
            v-model="choiceModel"
            :items="items"
        />
        <ComboField
            v-else-if="kind === 'combo'"
            v-model="textModel"
            :items="items"
            :maxlength="def.maxLength"
        />
        <!-- An explicit label keeps reka from reading the label's `innerText`, which forces a layout per switch. -->
        <USwitch v-else-if="kind === 'checkbox'" v-model="boolModel" :aria-label="label ?? attrLabel(name, def)" />
        <SegmentedControl
            v-else-if="kind === 'buttons'"
            :model-value="model as boolean"
            :items="onOffItems"
            :data-testid="`attr-${name}-buttons`"
            @update:model-value="model = $event"
        />
        <div v-else-if="kind === 'slider'" class="flex items-center gap-3">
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
        <OptionalNumberField v-else-if="kind === 'number'" v-model="numberModel" :step="def.step" />
        <UTextarea
            v-else-if="kind === 'textarea'"
            v-model="textModel"
            :rows="2"
            autocomplete="off"
            autoresize
            class="w-full"
        />
        <UInput
            v-else
            v-model="textModel"
            :type="kind === 'password' ? 'password' : 'text'"
            :maxlength="def.maxLength"
            :placeholder="def.placeholder"
            :autocomplete="kind === 'password' ? 'new-password' : 'off'"
            class="w-full"
        />
        <p v-if="warning" class="mt-1 flex items-start gap-1 text-sm text-warning" data-testid="attr-warning">
            <UIcon name="i-bi-exclamation-triangle" class="mt-0.5 size-4 shrink-0" />
            {{ warning }}
        </p>
    </UFormField>
</template>
