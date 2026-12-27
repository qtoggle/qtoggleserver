<script setup lang="ts">
import {computed} from 'vue'

import {OTHER_GROUP, attrdefSections, groupKey, groupTitle, innerDef, orderedAttrdefs} from '@/attrdefs/build'
import type {EntryPath} from '@/attrdefs/entries'
import {overriddenValue} from '@/attrdefs/nested'
import type {Attrdef, FieldErrors} from '@/attrdefs/types'
import FormGroup from '@/components/FormGroup.vue'
import FormSection from '@/components/FormSection.vue'

import AttrdefField from './AttrdefField.vue'
import InheritedField from './InheritedField.vue'

/** The fields of an object with fixed keys. */
const props = defineProps<{
    def: Attrdef
    path: EntryPath
    errors?: Record<string, FieldErrors>
    /** Shows each group as a section of a page. The fields without a group go under this title. */
    sectionsTitle?: string
}>()
const model = defineModel<Record<string, unknown>>({required: true})

// Goes after any order that a definition sets.
const BASE_ORDER = 1e6

const sections = computed(() => {
    // Properties without an order keep the one they are defined in, rather than going by label.
    const properties = Object.fromEntries(Object.entries(props.def.properties ?? {})
        .map(([name, def], i) => [name, {...def, order: def.order ?? BASE_ORDER + i}]))
    const entries = orderedAttrdefs(properties)
        // A read-only object shows only what it has.
        .filter(({name}) => props.def.modifiable || Object.hasOwn(model.value, name))
        .map(({name, def}) => ({name, def: {...innerDef(def, !!props.def.modifiable), group: def.group}}))

    return attrdefSections(entries)
})
/** Where the fields of a group go: a section of the page, a titled group, or just one below the other. */
const holder = computed(() => props.sectionsTitle ? FormSection : titled.value ? FormGroup : 'div')
/** The first section here is not the first one of the page, so it keeps the line above it. */
const holderClass = computed(() => (
    props.sectionsTitle ? 'first:border-t! first:pt-8!' : titled.value ? undefined : 'flex flex-col gap-4'
))
const titled = computed(() => sections.value.some(section => section.key !== groupKey(OTHER_GROUP)))

function titleOf(section: {key: string, name: string}): string | undefined {
    if (props.sectionsTitle && section.key === groupKey(OTHER_GROUP)) {
        return props.sectionsTitle
    }

    return props.sectionsTitle || titled.value ? groupTitle(section.name) : undefined
}

/** An optional property left empty is left out of the object. Null stays where it is a value of its own. */
function set(name: string, def: Attrdef, value: unknown): void {
    const empty = value === undefined || (value === null && !def.nullable) ||
        (!def.required && (value === '' || (Array.isArray(value) && !value.length)))
    if (empty) {
        remove(name)
    }
    else {
        model.value = {...model.value, [name]: value}
    }
}

/** An overridden property left empty stays, as an error. Without it, the inherited value would silently come back. */
function setOverridden(name: string, def: Attrdef, value: unknown): void {
    const empty = value === '' || (value === null && !def.nullable)
    model.value = {...model.value, [name]: empty ? undefined : value}
}

function remove(name: string): void {
    model.value = Object.fromEntries(Object.entries(model.value).filter(([key]) => key !== name))
}
</script>

<template>
    <div :class="sectionsTitle ? 'contents' : 'flex flex-col gap-4'">
        <component
            :is="holder"
            v-for="section in sections"
            :key="section.key"
            :title="titleOf(section)"
            :class="holderClass"
            :data-group="section.key"
        >
            <template v-for="entry in section.entries" :key="entry.name">
                <InheritedField
                    v-if="entry.def.inherited"
                    :name="entry.name"
                    :def="entry.def"
                    :path="[...path, entry.name]"
                    :model-value="model[entry.name]"
                    :overridden="Object.hasOwn(model, entry.name)"
                    :error="errors?.[entry.name]?.message"
                    :inside="errors?.[entry.name]?.inside"
                    @update:model-value="setOverridden(entry.name, entry.def, $event)"
                    @override="setOverridden(entry.name, entry.def, overriddenValue(entry.def))"
                    @reset="remove(entry.name)"
                />
                <AttrdefField
                    v-else
                    :name="entry.name"
                    :def="entry.def"
                    :path="[...path, entry.name]"
                    :model-value="model[entry.name]"
                    :error="errors?.[entry.name]?.message"
                    :inside="errors?.[entry.name]?.inside"
                    :clearable="!entry.def.required"
                    @update:model-value="set(entry.name, entry.def, $event)"
                />
            </template>
        </component>
    </div>
</template>
