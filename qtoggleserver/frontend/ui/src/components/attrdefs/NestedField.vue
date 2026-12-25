<script setup lang="ts">
import {computed, ref, useId} from 'vue'

import {choiceItems, fieldKind, hasOwnNull, notSetLabel, simpleText} from '@/attrdefs/build'
import type {EntryPath} from '@/attrdefs/entries'
import type {MapEntry} from '@/attrdefs/nested'
import {newUIValue} from '@/attrdefs/nested'
import type {Attrdef, FieldErrors} from '@/attrdefs/types'
import {strings} from '@/strings'

import EntryRows from './EntryRows.vue'
import ListRows from './ListRows.vue'
import MapRows from './MapRows.vue'
import NoneButton from './NoneButton.vue'
import PropertyFields from './PropertyFields.vue'

/** A list or an object, with its label and the fields for what it holds. */
const props = defineProps<{
    name: string
    def: Attrdef
    path: EntryPath
    label: string
    error?: string | null
    inside?: Record<string, FieldErrors>
    /** The value may be missing. An object that may be missing or null has a switch that turns it on and off. */
    clearable?: boolean
    warning?: string | null
    /** Without the label and the description, for a union that shows its own. */
    bare?: boolean
}>()
const model = defineModel<unknown>({required: true})

const labelId = useId()
const n = strings.attrdefs.nested

const kind = computed(() => fieldKind(props.def))
const readonly = computed(() => !props.def.modifiable)
const list = computed(() => (Array.isArray(model.value) ? model.value as unknown[] : []))
const object = computed(() => model.value as Record<string, unknown> | undefined)
const missing = computed(() => model.value == null)
const empty = computed(() => Object.keys(model.value ?? {}).length === 0)
/** An object that may be missing or null is on or off as a whole. */
const switchable = computed(() => (
    (props.clearable || props.def.nullable) && !readonly.value && kind.value === 'group'
))
/** An empty list counts as missing, but an empty object doesn't. */
const unset = computed(() => (kind.value === 'group' ? missing.value : empty.value))
const ownNull = computed(() => !readonly.value && hasOwnNull(props.def, props.clearable))
/** Tells what an empty list or a missing object stands for. For most objects, the switch says enough. */
const hint = computed(() => {
    if (readonly.value || !unset.value || (switchable.value && !ownNull.value)) {
        return undefined
    }
    if (model.value === null) {
        return n.none
    }

    return props.clearable && props.def.default != null ? notSetLabel(props.def) : undefined
})

// What the object was before it was turned off or on, so that going back changes nothing.
const lastObject = ref<unknown>()
const lastMissing = ref<undefined | null>(props.clearable ? undefined : null)
const on = computed({
    get: () => !missing.value,
    set: (value: boolean) => {
        if (value) {
            lastMissing.value = model.value as undefined | null
            model.value = lastObject.value ?? newUIValue(props.def)
        }
        else {
            lastObject.value = model.value
            model.value = lastMissing.value
        }
    }
})

/** The choices, and any value that is not among them, so that the user can see it and remove it. */
const choices = computed(() => {
    const items = choiceItems(props.def.items ?? {})
    const unknown = list.value.filter(value => !items.some(item => item.value === value))

    return [...items, ...unknown.map(value => ({label: String(value), value: value as string | number}))]
})
const choiceError = computed(() => (
    kind.value === 'multiselect' ? Object.values(props.inside ?? {})[0]?.message : undefined
))
const mandatory = computed(() => props.def.required && !props.def.nullable && !readonly.value)
const badges = computed(() => list.value.map(value => simpleText(props.def.items ?? {}, value)))
</script>

<template>
    <div
        role="group"
        :aria-labelledby="bare ? undefined : labelId"
        :aria-label="bare ? label : undefined"
        class="text-sm"
        :data-testid="bare ? undefined : `attr-${name}`"
    >
        <div v-if="!bare" class="flex items-center justify-between gap-2">
            <span
                :id="labelId"
                class="font-medium text-default"
                :class="mandatory && `after:ms-0.5 after:text-error after:content-['*']`"
            >
                {{ label }}
            </span>
            <NoneButton
                v-if="ownNull && unset"
                v-model="model"
                :field="label"
                size="xs"
            />
            <USwitch
                v-if="switchable"
                v-model="on"
                :aria-label="label"
                :data-testid="`attr-${name}-switch`"
            />
        </div>
        <p v-if="def.description && !bare" class="text-muted">
            {{ def.description }}
        </p>

        <p v-if="hint" class="text-dimmed" data-testid="nested-hint">
            {{ hint }}
        </p>

        <div v-if="!(switchable && missing)" class="mt-1">
            <PropertyFields
                v-if="kind === 'group' && object && !(readonly && empty)"
                class="border-s-2 border-default ps-4"
                :def="def"
                :path="path"
                :model-value="object"
                :errors="inside"
                @update:model-value="model = $event"
            />
            <p v-else-if="readonly && empty" class="text-muted" data-static>
                {{ strings.attrdefs.none }}
            </p>
            <EntryRows
                v-else-if="kind === 'entries'"
                :name="name"
                :def="def"
                :label="label"
                :path="path"
                :model-value="list"
                :errors="inside"
                @update:model-value="model = $event"
            />
            <dl v-else-if="readonly && kind === 'map'" class="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1" data-static>
                <template v-for="entry in list as MapEntry[]" :key="entry.key">
                    <dt class="text-muted">
                        {{ entry.key }}
                    </dt>
                    <dd class="min-w-0 wrap-break-word">
                        {{ simpleText(def.values ?? {}, entry.value) }}
                    </dd>
                </template>
            </dl>
            <div v-else-if="readonly" class="flex flex-wrap gap-1" data-static>
                <UBadge
                    v-for="(badge, i) in badges"
                    :key="i"
                    :label="badge"
                    color="neutral"
                    variant="subtle"
                />
            </div>
            <USelectMenu
                v-else-if="kind === 'multiselect'"
                :model-value="list as (string | number)[]"
                :items="choices"
                value-key="value"
                multiple
                :placeholder="strings.attrdefs.choose"
                :aria-labelledby="bare ? undefined : labelId"
                :aria-label="bare ? label : undefined"
                virtualize
                class="w-full"
                @update:model-value="model = $event"
            />
            <MapRows
                v-else-if="kind === 'map'"
                :name="name"
                :def="def"
                :label="label"
                :model-value="list as MapEntry[]"
                :errors="inside"
                @update:model-value="model = $event"
            />
            <ListRows
                v-else
                :name="name"
                :def="def"
                :label="label"
                :model-value="list"
                :errors="inside"
                @update:model-value="model = $event"
            />
        </div>

        <p v-if="error ?? choiceError" class="mt-2 text-error" data-testid="nested-error">
            {{ error ?? choiceError }}
        </p>
        <p v-if="warning" class="mt-1 flex items-start gap-1 text-warning" data-testid="attr-warning">
            <UIcon name="i-bi-exclamation-triangle" class="mt-0.5 size-4 shrink-0" />
            {{ warning }}
        </p>
    </div>
</template>
