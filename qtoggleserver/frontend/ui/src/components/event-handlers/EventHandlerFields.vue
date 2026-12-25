<script setup lang="ts">
import type {Driver} from '@/api/endpoints'
import DriverFormFields from '@/components/drivers/DriverFormFields.vue'
import IdRow from '@/components/drivers/IdRow.vue'
import {handlerForm} from '@/event-handlers/event-handlers'
import type {HandlerFormErrors, HandlerFormValues} from '@/event-handlers/event-handlers'
import {strings} from '@/strings'

defineProps<{
    drivers: Driver[]
    errors: HandlerFormErrors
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
        :texts="t"
        :test-prefix="testPrefix"
    >
        <template #general>
            <UFormField
                v-if="values.isNew"
                :label="strings.drivers.id"
                :description="t.idDescription"
                :error="errors.id ?? undefined"
            >
                <UInput
                    :model-value="values.id"
                    :placeholder="t.idPlaceholder"
                    class="w-full"
                    autocomplete="off"
                    :data-testid="`${testPrefix}-id`"
                    @update:model-value="values = {...values, id: String($event)}"
                />
            </UFormField>
            <IdRow v-else :id="values.id" :test-id="`${testPrefix}-id`" />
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
