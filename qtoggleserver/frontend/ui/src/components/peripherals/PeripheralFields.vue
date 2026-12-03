<script setup lang="ts">
import {computed} from 'vue'

import FormSection from '@/components/FormSection.vue'
import SegmentedControl from '@/components/SegmentedControl.vue'
import type {ForceEnabledChoice, PeripheralFormValues} from '@/peripherals/peripherals'
import {strings} from '@/strings'

const props = defineProps<{
    errors: {name: string | null, params: string | null}
    /** Prefix of the fields' test ids. */
    testPrefix: string
    readonly?: boolean
    hideForceEnabled?: boolean
    /** Groups the fields in titled sections, as on a page; otherwise they are a plain list. */
    sectioned?: boolean
}>()
const values = defineModel<PeripheralFormValues>({required: true})

const t = strings.peripherals.form

const choices = computed(() => (Object.keys(t.forceEnabledChoices) as ForceEnabledChoice[])
    .map(value => ({value, label: t.forceEnabledChoices[value]})))

function set<K extends keyof PeripheralFormValues>(key: K, value: PeripheralFormValues[K]): void {
    values.value = {...values.value, [key]: value}
}
</script>

<template>
    <FormSection :flat="!sectioned" :title="t.sections.general.title" :description="t.sections.general.description">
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
                :maxlength="64"
                :disabled="props.readonly"
                class="w-full"
                autocomplete="off"
                :data-testid="`${testPrefix}-display-name`"
                @update:model-value="set('displayName', String($event))"
            />
        </UFormField>
    </FormSection>
    <FormSection :flat="!sectioned" :title="t.sections.driver.title" :description="t.sections.driver.description">
        <UFormField :label="t.driver" required>
            <UInput
                :model-value="values.driver"
                :placeholder="t.driverPlaceholder"
                :disabled="props.readonly"
                class="w-full"
                autocomplete="off"
                :data-testid="`${testPrefix}-driver`"
                @update:model-value="set('driver', String($event))"
            />
        </UFormField>
        <UFormField :label="t.params" :description="t.paramsDescription" :error="errors.params ?? undefined">
            <UTextarea
                :model-value="values.params"
                :rows="10"
                :disabled="props.readonly"
                class="w-full"
                :ui="{base: 'font-mono text-sm'}"
                spellcheck="false"
                autocomplete="off"
                :data-testid="`${testPrefix}-params`"
                @update:model-value="set('params', String($event))"
            />
        </UFormField>
    </FormSection>
    <FormSection
        v-if="!hideForceEnabled"
        :flat="!sectioned"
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
</template>
