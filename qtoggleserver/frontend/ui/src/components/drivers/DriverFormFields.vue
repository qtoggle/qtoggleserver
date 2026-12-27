<script setup lang="ts" generic="V extends DriverFormValues">
import {computed} from 'vue'

import type {Driver} from '@/api/endpoints'
import type {DriverProfileKind} from '@/api/types'
import {innerDef} from '@/attrdefs/build'
import type {FieldErrors} from '@/attrdefs/types'
import EntryDialog from '@/components/attrdefs/EntryDialog.vue'
import PropertyFields from '@/components/attrdefs/PropertyFields.vue'
import {useEntryDialog} from '@/components/attrdefs/open-entry'
import DriverProfilePicker from '@/components/driver-profiles/DriverProfilePicker.vue'
import FormSection from '@/components/FormSection.vue'
import SegmentedControl from '@/components/SegmentedControl.vue'
import {MAX_DISPLAY_NAME, paramsDef} from '@/drivers/form'
import type {DriverFormErrors, DriverFormLogic, DriverFormValues} from '@/drivers/form'
import {strings} from '@/strings'
import {formatText} from '@/utils/format'
import {confirm} from '@/utils/use-confirm'

import DriverFields from './DriverFields.vue'
import DriverJSON from './DriverJSON.vue'

/** The fields that all kinds of drivers have, as a form or as JSON. The own ones of a kind go in the slots. */
const props = defineProps<{
    drivers: Driver[]
    logic: DriverFormLogic<V>
    errors: DriverFormErrors
    /** Also shows that required fields are empty, which would be too early before the user tries to apply. */
    showMissing?: boolean
    /** Names of saved params that the driver doesn't take. */
    unknownParams?: string[]
    /** The driver only shows, and can't be changed. */
    fixedDriver?: boolean
    /** The kind of profiles that it can use, if any. */
    profileKind?: DriverProfileKind
    texts: {generalDescription: string, driverDescription: string, driverPathPlaceholder: string}
    /** Prefix of the fields' test ids. */
    testPrefix: string
}>()
const values = defineModel<V>({required: true})

const t = strings.drivers

const views = [{value: false, label: t.views.form}, {value: true, label: t.views.json}]

async function showView(json: boolean): Promise<void> {
    // The other view goes on from the last values without errors
    if (!props.logic.hasBrokenJSON(values.value, props.drivers) || await confirm(t.viewBroken)) {
        values.value = props.logic.inView(values.value, json, props.drivers)
    }
}

/** The definition of the params, or null when they are edited as JSON. */
const def = computed(() => {
    const def = paramsDef(values.value, props.drivers)

    return def.type ? {...def, modifiable: true} : null
})
const params = computed(() => values.value.params as Record<string, unknown>)
/** What the profile gives, whose entries can be opened, too. */
const inheritedParams = computed(() => (
    Object.fromEntries(Object.entries(def.value?.properties ?? {})
        .flatMap(([name, {inherited}]) => inherited ? [[name, inherited.value]] : []))
))
const paramErrors = computed((): Record<string, FieldErrors> => (
    Object.fromEntries(Object.entries(props.errors.params?.inside ?? {})
        .filter(([name]) => props.showMissing || params.value[name] !== undefined))
))

/** What is wrong with the JSON, leaving out what the form doesn't show yet. */
const problems = computed(() => {
    if (props.showMissing) {
        return props.errors.problems
    }
    const missing = Object.keys(props.errors.params?.inside ?? {}).filter(name => !(name in paramErrors.value))
    const early = ['driver', ...missing.map(name => `params.${name}`)]

    return props.errors.problems
        .filter(({path, message}) => message !== strings.attrdefs.validation.required || !early.includes(path))
})

const {open: dialogOpen, steps: entrySteps, show: openEntry, change: changeEntry} = useEntryDialog({
    defs: () => Object.fromEntries(Object.entries(def.value?.properties ?? {})
        .map(([name, inner]) => [name, innerDef(inner, !inner.inherited || Object.hasOwn(params.value, name))])),
    values: () => ({...inheritedParams.value, ...params.value}),
    errors: () => paramErrors.value,
    update: (name, value) => setParams({...params.value, [name]: value})
})

function setParams(value: unknown): void {
    values.value = {...values.value, params: value}
}
</script>

<template>
    <div class="flex justify-end pb-6">
        <SegmentedControl
            :model-value="values.json !== null"
            :items="views"
            :aria-label="t.view"
            :data-testid="`${testPrefix}-view`"
            @update:model-value="showView(!!$event)"
        />
    </div>
    <UAlert
        v-if="unknownParams?.length"
        :description="formatText(t.paramsUnknown, {names: unknownParams.join(', ')})"
        color="warning"
        variant="subtle"
        icon="i-bi-exclamation-triangle"
        class="mb-6"
        :data-testid="`${testPrefix}-unknown-params`"
    />
    <DriverJSON
        v-if="values.json !== null"
        v-model="values"
        :drivers="drivers"
        :logic="logic"
        :problems="problems"
        :test-prefix="testPrefix"
    />
    <template v-else>
        <FormSection
            :title="t.sections.general"
            :description="texts.generalDescription"
            class="border-t-0! pt-0!"
        >
            <slot name="general" />
            <UFormField :label="t.displayName">
                <UInput
                    :model-value="values.displayName"
                    :maxlength="MAX_DISPLAY_NAME"
                    class="w-full"
                    autocomplete="off"
                    :data-testid="`${testPrefix}-display-name`"
                    @update:model-value="values = {...values, displayName: String($event)}"
                />
            </UFormField>
            <slot name="general-end" />
        </FormSection>
        <FormSection :title="t.driver" :description="texts.driverDescription">
            <DriverFields
                v-model="values"
                :drivers="drivers"
                :errors="{driver: showMissing ? errors.driver : null, params: errors.params?.message}"
                :path-placeholder="texts.driverPathPlaceholder"
                :fixed="fixedDriver"
                :test-prefix="testPrefix"
            />
            <DriverProfilePicker
                v-if="profileKind && def"
                v-model="values"
                :kind="profileKind"
                :drivers="drivers"
                :error="errors.profile"
                :test-prefix="testPrefix"
            />
        </FormSection>
        <PropertyFields
            v-if="def"
            :def="def"
            :path="[]"
            :model-value="params"
            :errors="paramErrors"
            :sections-title="t.params"
            @update:model-value="setParams"
        />
        <slot name="advanced" />
        <EntryDialog
            v-model:open="dialogOpen"
            :steps="entrySteps"
            @show="openEntry"
            @change="changeEntry"
        />
    </template>
</template>
