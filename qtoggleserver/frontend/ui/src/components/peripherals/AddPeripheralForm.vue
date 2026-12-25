<script setup lang="ts">
import {computed, ref} from 'vue'

import {postPeripheral} from '@/api/endpoints'
import type {Driver} from '@/api/endpoints'
import type {Peripheral} from '@/api/types'
import DriverAddForm from '@/components/drivers/DriverAddForm.vue'
import {copyOfPeripheral, emptyFormValues, formErrors, peripheralForm, peripheralPath} from '@/peripherals/peripherals'
import {useDataStore} from '@/stores/data'

import PeripheralFields from './PeripheralFields.vue'

const props = defineProps<{
    drivers: Driver[]
    /** Start with a copy of this one. */
    original?: Peripheral
}>()

const data = useDataStore()
const initial = props.original ? copyOfPeripheral(props.original, props.drivers) : emptyFormValues()
const values = ref(initial)
const errors = computed(() => formErrors(values.value, data.slaves, props.drivers))
const dirty = computed(() => !peripheralForm.formValuesEqual(values.value, initial, props.drivers))

async function add(): Promise<string> {
    const peripheral = await postPeripheral(peripheralForm.addBody(values.value, props.drivers))
    // The server's event comes soon after; the page of the peripheral must not wait for it.
    data.setPeripheral(peripheral)

    return peripheralPath(peripheral.id)
}
</script>

<template>
    <DriverAddForm
        v-slot="{tried}"
        :valid="errors.valid"
        :dirty="dirty"
        :add="add"
        :cancel-path="original ? peripheralPath(original.id) : '/peripherals'"
        test-prefix="add-peripheral"
    >
        <PeripheralFields
            v-model="values"
            :drivers="drivers"
            :errors="errors"
            :show-missing="tried"
            test-prefix="add-peripheral"
            :hide-force-enabled="!original"
        />
    </DriverAddForm>
</template>
