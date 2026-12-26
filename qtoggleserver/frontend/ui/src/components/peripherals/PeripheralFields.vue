<script setup lang="ts">
import type {Driver} from '@/api/endpoints'
import DriverFormFields from '@/components/drivers/DriverFormFields.vue'
import FormSection from '@/components/FormSection.vue'
import SegmentedControl from '@/components/SegmentedControl.vue'
import {peripheralForm} from '@/peripherals/peripherals'
import type {ForceEnabledChoice, PeripheralFormErrors, PeripheralFormValues} from '@/peripherals/peripherals'
import {strings} from '@/strings'

defineProps<{
    drivers: Driver[]
    errors: PeripheralFormErrors
    showMissing?: boolean
    unknownParams?: string[]
    testPrefix: string
    hideForceEnabled?: boolean
}>()
const values = defineModel<PeripheralFormValues>({required: true})

const t = strings.peripherals.form

const choices = (Object.keys(t.forceEnabledChoices) as ForceEnabledChoice[])
    .map(value => ({value, label: t.forceEnabledChoices[value]}))
</script>

<template>
    <DriverFormFields
        v-model="values"
        :drivers="drivers"
        :logic="peripheralForm"
        :errors="errors"
        :show-missing="showMissing"
        :unknown-params="unknownParams"
        profile-kind="peripheral"
        :texts="t"
        :test-prefix="testPrefix"
    >
        <template #general>
            <slot name="general" />
            <UFormField :label="t.name" :error="errors.name ?? undefined">
                <UInput
                    :model-value="values.name"
                    :placeholder="t.namePlaceholder"
                    class="w-full"
                    autocomplete="off"
                    :data-testid="`${testPrefix}-name`"
                    @update:model-value="values = {...values, name: String($event)}"
                />
            </UFormField>
        </template>
        <template #advanced>
            <FormSection
                v-if="!hideForceEnabled"
                :title="t.advanced.title"
                :description="t.advanced.description"
            >
                <UFormField :label="t.forceEnabled" :description="t.forceEnabledDescription">
                    <SegmentedControl
                        :model-value="values.forceEnabled"
                        :items="choices"
                        :data-testid="`${testPrefix}-force-enabled`"
                        @update:model-value="values = {...values, forceEnabled: $event as ForceEnabledChoice}"
                    />
                </UFormField>
            </FormSection>
        </template>
    </DriverFormFields>
</template>
