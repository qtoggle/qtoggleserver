<script setup lang="ts">
import {computed} from 'vue'

import {attrLabel, choiceItems, fieldKind, sliderTicks} from '@/attrdefs/build'
import type {Attrdef} from '@/attrdefs/types'
import OptionalNumberField from '@/dashboard/widgets/forms/OptionalNumberField.vue'
import {strings} from '@/strings'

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
const readonly = computed(() => !props.def.modifiable)
// Short values sit beside their label, which keeps long forms short.
const compact = computed(() => (readonly.value && kind.value !== 'flags') || kind.value === 'checkbox')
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
    <UFormField
        :label="label ?? attrLabel(name, def)"
        :description="def.description"
        :hint="def.unit"
        :error="error || undefined"
        :required="def.required && !readonly"
        :orientation="compact ? 'horizontal' : 'vertical'"
        :ui="compact ? {container: 'flex flex-col items-end text-right'} : undefined"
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
        <p v-else-if="readonly" class="whitespace-pre-wrap wrap-break-word text-sm" data-static>
            {{ staticText }}
        </p>
        <USelect
            v-else-if="kind === 'select'"
            v-model="choiceModel"
            :items="items"
            class="w-full"
        />
        <ComboField
            v-else-if="kind === 'combo'"
            v-model="textModel"
            :items="items"
            :maxlength="def.maxLength"
        />
        <USwitch v-else-if="kind === 'checkbox'" v-model="boolModel" />
        <div v-else-if="kind === 'buttons'" class="flex gap-1">
            <UButton
                v-for="on in [false, true]"
                :key="String(on)"
                :label="on ? strings.attrdefs.on : strings.attrdefs.off"
                :color="model === on ? 'primary' : 'neutral'"
                :variant="model === on ? 'solid' : 'outline'"
                :aria-pressed="model === on"
                :data-testid="`attr-${name}-${on ? 'on' : 'off'}`"
                @click="model = on"
            />
        </div>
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
            autoresize
            class="w-full"
        />
        <UInput
            v-else
            v-model="textModel"
            :type="kind === 'password' ? 'password' : 'text'"
            :maxlength="def.maxLength"
            :placeholder="def.placeholder"
            autocomplete="off"
            class="w-full"
        />
        <p v-if="warning" class="mt-1 flex items-start gap-1 text-sm text-warning" data-testid="attr-warning">
            <UIcon name="i-lucide-triangle-alert" class="mt-0.5 size-4 shrink-0" />
            {{ warning }}
        </p>
    </UFormField>
</template>
