<script setup lang="ts">
import {computed} from 'vue'

import type {PeripheralDriver} from '@/api/endpoints'
import {innerDef} from '@/attrdefs/build'
import type {FieldErrors} from '@/attrdefs/types'
import EntryDialog from '@/components/attrdefs/EntryDialog.vue'
import PropertyFields from '@/components/attrdefs/PropertyFields.vue'
import {useEntryDialog} from '@/components/attrdefs/open-entry'
import FormSection from '@/components/FormSection.vue'
import SegmentedControl from '@/components/SegmentedControl.vue'
import {MAX_DISPLAY_NAME, hasBrokenJSON, inView, paramsDef} from '@/peripherals/peripherals'
import type {ForceEnabledChoice, PeripheralFormErrors, PeripheralFormValues} from '@/peripherals/peripherals'
import {strings} from '@/strings'
import {formatText} from '@/utils/format'
import {confirm} from '@/utils/use-confirm'

import DriverFields from './DriverFields.vue'
import PeripheralJSON from './PeripheralJSON.vue'

const props = defineProps<{
    drivers: PeripheralDriver[]
    errors: PeripheralFormErrors
    /** Also shows that required fields are empty, which would be too early before the user tries to apply. */
    showMissing?: boolean
    /** Names of saved params that the driver doesn't take. */
    unknownParams?: string[]
    /** Prefix of the fields' test ids. */
    testPrefix: string
    readonly?: boolean
    hideForceEnabled?: boolean
}>()
const values = defineModel<PeripheralFormValues>({required: true})

const t = strings.peripherals.form

const choices = computed(() => (Object.keys(t.forceEnabledChoices) as ForceEnabledChoice[])
    .map(value => ({value, label: t.forceEnabledChoices[value]})))

const views = [{value: false, label: t.views.form}, {value: true, label: t.views.json}]

async function showView(json: boolean): Promise<void> {
    // The other view goes on from the last values without errors
    if (!hasBrokenJSON(values.value, props.drivers) || await confirm(t.viewBroken)) {
        values.value = inView(values.value, json, props.drivers)
    }
}

/** The definition of the params, or null when they are edited as JSON. */
const def = computed(() => {
    const def = paramsDef(values.value, props.drivers)

    return def.type ? {...def, modifiable: !props.readonly} : null
})
const params = computed(() => values.value.params as Record<string, unknown>)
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
        .map(([name, inner]) => [name, innerDef(inner, !props.readonly)])),
    values: () => params.value,
    errors: () => paramErrors.value,
    update: (name, value) => set('params', {...params.value, [name]: value})
})

function set<K extends keyof PeripheralFormValues>(key: K, value: PeripheralFormValues[K]): void {
    values.value = {...values.value, [key]: value}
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
    <PeripheralJSON
        v-if="values.json !== null"
        v-model="values"
        :drivers="drivers"
        :problems="problems"
        :test-prefix="testPrefix"
        :readonly="readonly"
    />
    <template v-else>
        <FormSection
            :title="t.sections.general.title"
            :description="t.sections.general.description"
            class="border-t-0! pt-0!"
        >
            <slot name="general" />
            <UFormField :label="t.name" :error="errors.name ?? undefined">
                <UInput
                    :model-value="values.name"
                    :placeholder="t.namePlaceholder"
                    :disabled="props.readonly"
                    class="w-full"
                    autocomplete="off"
                    :data-testid="`${testPrefix}-name`"
                    @update:model-value="set('name', String($event))"
                />
            </UFormField>
            <UFormField :label="t.displayName">
                <UInput
                    :model-value="values.displayName"
                    :maxlength="MAX_DISPLAY_NAME"
                    :disabled="props.readonly"
                    class="w-full"
                    autocomplete="off"
                    :data-testid="`${testPrefix}-display-name`"
                    @update:model-value="set('displayName', String($event))"
                />
            </UFormField>
        </FormSection>
        <FormSection :title="t.sections.driver.title" :description="t.sections.driver.description">
            <DriverFields
                v-model="values"
                :drivers="drivers"
                :errors="{driver: showMissing ? errors.driver : null, params: errors.params?.message}"
                :test-prefix="testPrefix"
                :readonly="readonly"
            />
        </FormSection>
        <PropertyFields
            v-if="def"
            :def="def"
            :path="[]"
            :model-value="params"
            :errors="paramErrors"
            :sections-title="t.params"
            @update:model-value="set('params', $event)"
        />
        <FormSection
            v-if="!hideForceEnabled"
            :title="t.sections.advanced.title"
            :description="t.sections.advanced.description"
        >
            <UFormField :label="t.forceEnabled" :description="t.forceEnabledDescription">
                <SegmentedControl
                    :model-value="values.forceEnabled"
                    :items="choices"
                    :disabled="props.readonly"
                    :data-testid="`${testPrefix}-force-enabled`"
                    @update:model-value="set('forceEnabled', $event as ForceEnabledChoice)"
                />
            </UFormField>
        </FormSection>
        <EntryDialog
            v-model:open="dialogOpen"
            :steps="entrySteps"
            @show="openEntry"
            @change="changeEntry"
        />
    </template>
</template>
