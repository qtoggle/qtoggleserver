<script setup lang="ts" generic="V extends DriverFormValues">
import {computed} from 'vue'

import type {Driver} from '@/api/endpoints'
import ChoiceSelect from '@/components/attrdefs/ChoiceSelect.vue'
import {findDriver, paramsDef, withDriver} from '@/drivers/form'
import type {DriverFormValues} from '@/drivers/form'
import {strings} from '@/strings'
import {collator} from '@/ports/devices'
import {formatText} from '@/utils/format'

/** Picks the driver. One that the UI has no definitions for also gets a JSON field for its params. */
const props = defineProps<{
    drivers: Driver[]
    errors: {driver?: string | null, params?: string | null}
    /** An example of a path. */
    pathPlaceholder: string
    /** The driver only shows, and can't be changed. */
    fixed?: boolean
    testPrefix: string
}>()
const values = defineModel<V>({required: true})

const CUSTOM = '__custom__'

const t = strings.drivers

const items = computed(() => [
    ...props.drivers
        .map(({driver, display_name, description, error}) => ({
            // All have a second line. The path tells more about a driver that failed to load or says nothing itself.
            value: driver, label: display_name, description: (!error && description) || driver,
            phrase: [display_name, description, driver].filter(Boolean).join(' ')
        }))
        .sort((a, b) => collator.compare(a.label, b.label) || collator.compare(a.value, b.value)),
    {value: CUSTOM, label: t.driverCustom, description: t.driverPathDescription, pinned: true}
])
const picked = computed({
    get: () => values.value.custom ? CUSTOM : values.value.driver || undefined,
    set: (value: string | number | undefined) => {
        if (value && value !== picked.value) {
            const custom = value === CUSTOM
            const driver = custom ? values.value.driver : String(value)
            values.value = withDriver(values.value, driver, custom, props.drivers)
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
        :required="!fixed"
    >
        <ChoiceSelect
            v-model="picked"
            :items="items"
            :placeholder="t.driverPick"
            :disabled="fixed"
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
            :placeholder="pathPlaceholder"
            :disabled="fixed"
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
            class="w-full"
            :ui="{base: 'font-mono text-sm'}"
            spellcheck="false"
            autocomplete="off"
            :data-testid="`${testPrefix}-params`"
            @update:model-value="values = {...values, params: String($event)}"
        />
    </UFormField>
</template>
