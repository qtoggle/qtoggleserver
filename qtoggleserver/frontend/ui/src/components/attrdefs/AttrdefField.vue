<script setup lang="ts">
import {computed} from 'vue'

import {attrLabel, choiceItems, fieldKind, hasOwnNull, needsText} from '@/attrdefs/build'
import type {EntryPath} from '@/attrdefs/entries'
import type {UnionValue} from '@/attrdefs/nested'
import {isNested} from '@/attrdefs/nested'
import type {Attrdef, FieldErrors} from '@/attrdefs/types'
import type {DotTone, Tone} from '@/devices/stats'
import {
    batteryTone, clampPercent, temperatureDot, temperatureText, usageTone, wifiLevel, wifiText
} from '@/devices/stats'
import {strings} from '@/strings'

import AttrdefInput from './AttrdefInput.vue'
import NestedField from './NestedField.vue'
import NoneButton from './NoneButton.vue'
import UnionField from './UnionField.vue'

const props = defineProps<{
    name: string
    def: Attrdef
    /** Where the value is in its form; an attribute's own name by default. */
    path?: EntryPath
    /** Shown instead of the definition's name. */
    label?: string
    error?: string | null
    /** The errors of what a list or an object holds. */
    inside?: Record<string, FieldErrors>
    /** The value may be missing, as for an optional property of an object. */
    clearable?: boolean
    warning?: string | null
}>()
const model = defineModel<unknown>({required: true})

const kind = computed(() => fieldKind(props.def))
const union = computed(() => model.value as UnionValue | null | undefined)
const readonly = computed(() => !props.def.modifiable)
// Short values sit beside their label, which keeps long forms short.
const compact = computed(() => (
    (readonly.value && kind.value !== 'flags') || (kind.value === 'checkbox' && !props.clearable && !props.def.nullable)
))
const mandatory = computed(() => !props.def.nullable && (props.def.required ?? needsText(props.def)))
/** Selects offer null among their choices. */
const noneButton = computed(() => (
    hasOwnNull(props.def, props.clearable) && kind.value !== 'select' && kind.value !== 'checkbox'
))
const items = computed(() => choiceItems(props.def))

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

    return String(value)
})
</script>

<template>
    <UnionField
        v-if="def.type === 'union'"
        :name="name"
        :def="def"
        :path="path ?? [name]"
        :label="label ?? attrLabel(name, def)"
        :model-value="union"
        :error="error"
        :inside="inside"
        :clearable="clearable"
        :warning="warning"
        @update:model-value="model = $event"
    />
    <NestedField
        v-else-if="isNested(def)"
        v-model="model"
        :name="name"
        :def="def"
        :path="path ?? [name]"
        :label="label ?? attrLabel(name, def)"
        :error="error"
        :inside="inside"
        :clearable="clearable"
        :warning="warning"
    />
    <UFormField
        v-else
        :label="label ?? attrLabel(name, def)"
        :description="def.description"
        :hint="readonly || kind === 'meter' ? undefined : def.unit"
        :error="error || undefined"
        :required="mandatory && !readonly"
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
        <div v-else-if="noneButton" class="flex items-center gap-2">
            <AttrdefInput
                v-model="model"
                :name="name"
                :def="def"
                :label="label ?? attrLabel(name, def)"
                clearable
            />
            <NoneButton v-model="model" :field="label ?? attrLabel(name, def)" />
        </div>
        <AttrdefInput
            v-else
            v-model="model"
            :name="name"
            :def="def"
            :label="label ?? attrLabel(name, def)"
            :clearable="clearable"
        />
        <p v-if="warning" class="mt-1 flex items-start gap-1 text-sm text-warning" data-testid="attr-warning">
            <UIcon name="i-bi-exclamation-triangle" class="mt-0.5 size-4 shrink-0" />
            {{ warning }}
        </p>
    </UFormField>
</template>
