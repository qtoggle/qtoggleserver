<script setup lang="ts">
import {computed} from 'vue'

import type {PeripheralDriver} from '@/api/endpoints'
import {findDriver, paramsDef, withDriver} from '@/peripherals/peripherals'
import type {PeripheralFormValues} from '@/peripherals/peripherals'
import {strings} from '@/strings'
import {collator} from '@/ports/devices'
import {formatText} from '@/utils/format'

/** Picks the driver. One that the UI has no definitions for also gets a JSON field for its params. */
const props = defineProps<{
    drivers: PeripheralDriver[]
    errors: {driver?: string | null, params?: string | null}
    testPrefix: string
    readonly?: boolean
}>()
const values = defineModel<PeripheralFormValues>({required: true})

const CUSTOM = '__custom__'

const t = strings.peripherals.form

const items = computed(() => [
    ...props.drivers
        .map(({driver, display_name, description, error}) => ({
            // All have a second line. The path tells more about a driver that failed to load or says nothing itself.
            value: driver, label: display_name, description: (!error && description) || driver
        }))
        .sort((a, b) => collator.compare(a.label, b.label) || collator.compare(a.value, b.value)),
    {value: CUSTOM, label: t.driverCustom, description: t.driverPathDescription}
])
const picked = computed({
    get: () => values.value.custom ? CUSTOM : values.value.driver || undefined,
    set: (value: string | undefined) => {
        if (value && value !== picked.value) {
            const custom = value === CUSTOM
            values.value = withDriver(values.value, custom ? values.value.driver : value, custom, props.drivers)
        }
    }
})
const info = computed(() => values.value.custom ? undefined : findDriver(props.drivers, values.value.driver))
const asJSON = computed(() => (
    (values.value.custom || !!values.value.driver) && !paramsDef(values.value, props.drivers).type
))
</script>

<template>
    <UFormField
        :label="t.driver"
        :help="info?.description ?? undefined"
        :error="!values.custom && errors.driver || undefined"
        required
    >
        <USelectMenu
            v-model="picked"
            :items="items"
            value-key="value"
            :filter-fields="['label', 'description', 'value']"
            :placeholder="t.driverPick"
            :disabled="readonly"
            class="w-full"
            :data-testid="`${testPrefix}-driver`"
        />
    </UFormField>
    <UFormField
        v-if="values.custom"
        :label="t.driverPath"
        :description="t.driverPathDescription"
        :error="errors.driver || undefined"
        required
    >
        <UInput
            :model-value="values.driver"
            :placeholder="t.driverPathPlaceholder"
            :disabled="readonly"
            class="w-full"
            autocomplete="off"
            :data-testid="`${testPrefix}-driver-path`"
            @update:model-value="values = {...values, driver: String($event)}"
        />
    </UFormField>
    <UAlert
        v-if="info?.error"
        :description="formatText(t.driverError, {error: info.error})"
        color="warning"
        variant="subtle"
        icon="i-bi-exclamation-triangle"
        :data-testid="`${testPrefix}-driver-error`"
    />
    <UFormField
        v-if="asJSON"
        :label="t.params"
        :description="t.paramsDescription"
        :error="errors.params || undefined"
    >
        <UTextarea
            :model-value="String(values.params)"
            :rows="10"
            :disabled="readonly"
            class="w-full"
            :ui="{base: 'font-mono text-sm'}"
            spellcheck="false"
            autocomplete="off"
            :data-testid="`${testPrefix}-params`"
            @update:model-value="values = {...values, params: String($event)}"
        />
    </UFormField>
</template>
