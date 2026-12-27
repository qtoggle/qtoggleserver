<script setup lang="ts">
import {computed} from 'vue'

import {deletePeripheral, getPeripherals, patchPeripheral} from '@/api/endpoints'
import type {Driver} from '@/api/endpoints'
import type {Peripheral} from '@/api/types'
import DriverEditForm from '@/components/drivers/DriverEditForm.vue'
import {formErrors, formValuesFrom, peripheralForm, peripheralLabel, peripheralPath} from '@/peripherals/peripherals'
import type {PeripheralFormErrors, PeripheralFormValues} from '@/peripherals/peripherals'
import {portCountText} from '@/ports/ports'
import {useDataStore} from '@/stores/data'
import {strings} from '@/strings'

import PeripheralFields from './PeripheralFields.vue'

const props = defineProps<{
    peripheral: Peripheral
    drivers: Driver[]
    reloadDrivers: () => Promise<void>
}>()
const emit = defineEmits<{leaving: [leaving: boolean]}>()

const t = strings.peripherals.form

const data = useDataStore()

const portCount = computed(() => {
    const count = props.peripheral.ports.length
    return count ? portCountText(count) : strings.peripherals.ports.none
})

function errorsOf(values: PeripheralFormValues, saved: PeripheralFormValues): PeripheralFormErrors {
    return formErrors(values, data.slaves, props.drivers, saved)
}
async function refresh(): Promise<void> {
    data.setPeripherals(await getPeripherals())
}
</script>

<template>
    <DriverEditForm
        v-slot="{values, update, saved, tried, unknownParams}"
        :item="peripheral"
        :label="peripheralLabel(peripheral)"
        :drivers="drivers"
        :reload-drivers="reloadDrivers"
        :logic="peripheralForm"
        :values-from="formValuesFrom"
        :is-valid="(values, saved) => errorsOf(values, saved).valid"
        :change="body => patchPeripheral(peripheral.id, body)"
        :remove="() => deletePeripheral(peripheral.id)"
        :refresh="refresh"
        :path-of="peripheralPath"
        list-path="/peripherals"
        profile-kind="peripheral"
        :texts="t"
        test-prefix="peripheral"
        @leaving="emit('leaving', $event)"
        @renamed="data.setPeripheral($event, peripheral.id)"
    >
        <PeripheralFields
            :model-value="values"
            :drivers="drivers"
            :errors="errorsOf(values, saved)"
            :show-missing="tried"
            :unknown-params="unknownParams"
            test-prefix="peripheral"
            @update:model-value="update"
        >
            <template #general>
                <div class="flex items-center justify-between gap-4 text-sm">
                    <span class="font-medium">{{ strings.drivers.id }}</span>
                    <span class="text-muted" data-testid="peripheral-id">{{ peripheral.id }}</span>
                </div>
                <div class="flex items-center gap-4 text-sm">
                    <span class="mr-auto font-medium">{{ t.ports }}</span>
                    <span class="text-muted" data-testid="peripheral-port-count">{{ portCount }}</span>
                    <UButton
                        v-if="peripheral.ports.length"
                        :to="`${peripheralPath(peripheral.id)}/ports`"
                        :label="t.showPorts"
                        icon="i-bi-plug"
                        color="neutral"
                        variant="outline"
                        size="sm"
                        data-testid="peripheral-show-ports"
                    />
                </div>
            </template>
        </PeripheralFields>
    </DriverEditForm>
</template>
