<script setup lang="ts">
import type {Driver} from '@/api/endpoints'
import DriverFormFields from '@/components/drivers/DriverFormFields.vue'
import type {DriverFormErrors} from '@/drivers/form'
import {handlerForm} from '@/event-handlers/event-handlers'
import type {HandlerFormValues} from '@/event-handlers/event-handlers'
import {strings} from '@/strings'

defineProps<{
    drivers: Driver[]
    errors: DriverFormErrors
    showMissing?: boolean
    unknownParams?: string[]
    testPrefix: string
}>()
const values = defineModel<HandlerFormValues>({required: true})

const t = strings.eventHandlers.form
</script>

<template>
    <DriverFormFields
        v-model="values"
        :drivers="drivers"
        :logic="handlerForm"
        :errors="errors"
        :show-missing="showMissing"
        :unknown-params="unknownParams"
        profile-kind="event-handler"
        :texts="t"
        :test-prefix="testPrefix"
    >
        <template #general-end>
            <UFormField
                :label="t.enabled"
                :description="t.enabledDescription"
                orientation="horizontal"
            >
                <USwitch
                    :model-value="values.enabled"
                    :data-testid="`${testPrefix}-enabled`"
                    @update:model-value="values = {...values, enabled: !!$event}"
                />
            </UFormField>
        </template>
    </DriverFormFields>
</template>
