<script setup lang="ts">
import {computed, useId} from 'vue'

import {choiceItems, fieldKind} from '@/attrdefs/build'
import type {EntryPath} from '@/attrdefs/entries'
import type {MapEntry} from '@/attrdefs/nested'
import {newUIValue} from '@/attrdefs/nested'
import type {Attrdef, FieldErrors} from '@/attrdefs/types'
import {strings} from '@/strings'

import EntryRows from './EntryRows.vue'
import ListRows from './ListRows.vue'
import MapRows from './MapRows.vue'
import PropertyFields from './PropertyFields.vue'

/** A list or an object, with its label and the fields for what it holds. */
const props = defineProps<{
    name: string
    def: Attrdef
    path: EntryPath
    label: string
    error?: string | null
    inside?: Record<string, FieldErrors>
    /** The value may be missing; an object then has buttons to add and remove it. */
    clearable?: boolean
    warning?: string | null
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
/** An optional object comes and goes as a whole; an empty list already counts as missing. */
const removable = computed(() => props.clearable && !readonly.value && kind.value === 'group')

/** The choices, and any value that is not among them, so that the user can see it and remove it. */
const choices = computed(() => {
    const items = choiceItems(props.def.items ?? {})
    const unknown = list.value.filter(value => !items.some(item => item.value === value))

    return [...items, ...unknown.map(value => ({label: String(value), value: value as string | number}))]
})
const choiceError = computed(() => (
    kind.value === 'multiselect' ? Object.values(props.inside ?? {})[0]?.message : undefined
))
const badges = computed(() => list.value.map(value => (
    choices.value.find(item => item.value === value)?.label ?? String(value)
)))
</script>

<template>
    <div
        role="group"
        :aria-labelledby="labelId"
        class="text-sm"
        :data-testid="`attr-${name}`"
    >
        <div class="flex items-center justify-between gap-2">
            <span
                :id="labelId"
                class="font-medium text-default"
                :class="def.required && !readonly && `after:ms-0.5 after:text-error after:content-['*']`"
            >
                {{ label }}
            </span>
            <UButton
                v-if="removable && !missing"
                :label="n.remove"
                :aria-label="`${n.remove} ${label}`"
                color="neutral"
                variant="link"
                size="xs"
                :data-testid="`attr-${name}-remove`"
                @click="model = undefined"
            />
        </div>
        <p v-if="def.description" class="text-muted">
            {{ def.description }}
        </p>

        <div class="mt-1">
            <UButton
                v-if="removable && missing"
                :label="n.add"
                :aria-label="`${n.add} ${label}`"
                icon="i-bi-plus-lg"
                color="neutral"
                variant="subtle"
                size="sm"
                :data-testid="`attr-${name}-add`"
                @click="model = newUIValue(def)"
            />
            <PropertyFields
                v-else-if="kind === 'group' && object && !(readonly && empty)"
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
                        {{ entry.value }}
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
                :aria-labelledby="labelId"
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
