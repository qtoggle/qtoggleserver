<script setup lang="ts">
import {computed, provide, reactive, ref, watch} from 'vue'

import {
    attrdefSections, fieldErrors, groupDescription, groupTitle, valueFromUI, valueToUI
} from '@/attrdefs/build'
import type {EntryPath} from '@/attrdefs/entries'
import {changeAt, followPath} from '@/attrdefs/entries'
import type {MapEntry} from '@/attrdefs/nested'
import type {FieldErrors, OrderedAttrdef} from '@/attrdefs/types'
import type {NetworkValue} from '@/devices/network'
import type {WifiValue} from '@/devices/wifi'
import FormSection from '@/components/FormSection.vue'
import {strings} from '@/strings'
import {deepEqual} from '@/utils/deep-equal'

import AttrdefField from './AttrdefField.vue'
import EntryPanel from './EntryPanel.vue'
import NetworkField from './NetworkField.vue'
import WifiField from './WifiField.vue'
import {OPEN_ENTRY} from './open-entry'

const props = defineProps<{
    /** Already filtered and in display order. */
    defs: OrderedAttrdef[]
    /** The live attribute values. */
    attrs: Record<string, unknown>
    /** Names of attributes that wait for the device to come back online. */
    provisioning?: string[]
    /** Attributes that change all the time, so an edited one does not warn about it. */
    noUpdated?: string[]
    /** Changes when time dependent values, such as "5 s ago", need to be worked out again. */
    clock?: number
}>()

// What each field shows, and what it showed when last in sync with `attrs`. A field differs from it once edited.
const values = reactive<Record<string, unknown>>({})
const origs = reactive<Record<string, unknown>>({})
const updatedWarnings = ref<Record<string, string>>({})
const serverErrors = ref<Record<string, string>>({})

function copy<T>(value: T): T {
    return Array.isArray(value) ? [...value] as T : value
}

function sync(): void {
    const names = new Set(props.defs.map(entry => entry.name))
    for (const {name, def} of props.defs) {
        const ui = valueToUI(def, props.attrs[name])
        if (!(name in values)) {
            values[name] = copy(ui)
            origs[name] = copy(ui)
            continue
        }
        if (deepEqual(ui, origs[name])) {
            continue
        }

        const edited = def.modifiable && !deepEqual(values[name], origs[name])
        origs[name] = copy(ui)
        if (!edited) {
            values[name] = copy(ui)
            delete updatedWarnings.value[name]
        }
        else if (deepEqual(values[name], ui)) {
            delete updatedWarnings.value[name]
        }
        else if (!props.noUpdated?.includes(name)) {
            updatedWarnings.value[name] = strings.attrdefs.updatedMeanwhile
        }
    }

    for (const name of Object.keys(values)) {
        if (!names.has(name)) {
            delete values[name]
            delete origs[name]
            delete updatedWarnings.value[name]
            delete serverErrors.value[name]
        }
    }
}

watch(() => [props.defs, props.attrs, props.clock], sync, {deep: true, immediate: true})

const editedEntries = computed(() => props.defs.filter(({name, def}) => (
    def.modifiable && !deepEqual(values[name], origs[name])
)))
const dirty = computed(() => editedEntries.value.length > 0)

const validationErrors = computed(() => {
    const errors: Record<string, FieldErrors> = {}
    for (const {name, def} of editedEntries.value) {
        const error = fieldErrors(def, values[name], values)
        if (error) {
            errors[name] = error
        }
    }

    return errors
})

function onUpdate(name: string, value: unknown): void {
    values[name] = value
    delete serverErrors.value[name]
}

// The entry that the side panel shows. It stays while the panel closes, so that the panel doesn't go blank.
const entryPath = ref<EntryPath>([])
const panelOpen = ref(false)
const entrySteps = computed(() => {
    const defs = Object.fromEntries(props.defs.map(({name, def}) => [name, def]))

    return followPath(defs, values, validationErrors.value, entryPath.value)
})

function openEntry(path: EntryPath): void {
    entryPath.value = path
    panelOpen.value = true
}

provide(OPEN_ENTRY, openEntry)

function changeEntry([name, ...rest]: EntryPath, change: Partial<MapEntry>): void {
    const entry = props.defs.find(({name: other}) => other === name)
    if (entry) {
        onUpdate(entry.name, changeAt(entry.def, values[entry.name], rest, change))
    }
}

/** The field that shows attribute `name`: its own, or one that covers it. */
function fieldOf(name: string): string | undefined {
    return name in values ? name : props.defs.find(({def}) => def.covers?.includes(name))?.name
}

function warningFor({name, def}: OrderedAttrdef): string | null {
    if (props.provisioning?.some(other => other === name || def.covers?.includes(other))) {
        return strings.attrdefs.provisioned
    }

    return updatedWarnings.value[name] ?? def.checkWarning?.(values[name]) ?? null
}

/** The edited values, ready to send. Null is left out where it is not a value. */
function changes(): Record<string, unknown> {
    const result: Record<string, unknown> = {}
    for (const {name, def} of editedEntries.value) {
        const value = valueFromUI(def, values[name])
        if (def.covers) {
            Object.assign(result, value)
        }
        else if (value != null || def.nullable) {
            result[name] = value
        }
    }

    return result
}

/** Whether all edited values are valid; the fields show what is wrong. */
function validate(): boolean {
    return Object.keys(validationErrors.value).length === 0
}

function setError(name: string, message: string): boolean {
    const field = fieldOf(name)
    if (!field) {
        return false
    }
    serverErrors.value[field] = message

    return true
}

/** Take the edited values as the new starting point, once the server has them. */
function markApplied(names: string[]): void {
    for (const name of new Set(names.map(fieldOf))) {
        if (name) {
            origs[name] = copy(values[name])
            delete updatedWarnings.value[name]
        }
    }
}

const groups = computed(() => attrdefSections(props.defs))

const emit = defineEmits<{submit: []}>()
const NOT_TEXT = ['checkbox', 'radio', 'button']

/** Enter in a one-line field submits, as in a real form; textareas keep it for new lines. */
function onEnter(event: KeyboardEvent): void {
    const target = event.target
    if (!event.isComposing && target instanceof HTMLInputElement && !NOT_TEXT.includes(target.type)) {
        emit('submit')
    }
}

/** Put every field back to its live value. */
function reset(): void {
    for (const name of Object.keys(values)) {
        values[name] = copy(origs[name])
    }
    updatedWarnings.value = {}
    serverErrors.value = {}
}

defineExpose({dirty, changes, validate, setError, markApplied, reset})
</script>

<template>
    <div data-testid="attrdef-form" @keydown.enter="onEnter">
        <slot name="before" />
        <FormSection
            v-for="group in groups"
            :key="group.key"
            :title="groupTitle(group.name)"
            :description="groupDescription(group.name)"
            :data-group="group.key"
        >
            <template v-for="entry in group.entries" :key="entry.name">
                <NetworkField
                    v-if="entry.def.widget === 'network'"
                    :def="entry.def"
                    :model-value="values[entry.name] as NetworkValue"
                    :error="serverErrors[entry.name] ?? validationErrors[entry.name]?.message"
                    :warning="warningFor(entry)"
                    @update:model-value="onUpdate(entry.name, $event)"
                />
                <WifiField
                    v-else-if="entry.def.widget === 'wifi'"
                    :def="entry.def"
                    :model-value="values[entry.name] as WifiValue"
                    :error="serverErrors[entry.name] ?? validationErrors[entry.name]?.message"
                    :warning="warningFor(entry)"
                    @update:model-value="onUpdate(entry.name, $event)"
                />
                <AttrdefField
                    v-else
                    :name="entry.name"
                    :def="entry.def"
                    :model-value="values[entry.name]"
                    :error="serverErrors[entry.name] ?? validationErrors[entry.name]?.message"
                    :inside="validationErrors[entry.name]?.inside"
                    :warning="warningFor(entry)"
                    @update:model-value="onUpdate(entry.name, $event)"
                />
            </template>
        </FormSection>
        <EntryPanel
            v-model:open="panelOpen"
            :steps="entrySteps"
            @show="openEntry"
            @change="changeEntry"
        />
    </div>
</template>
