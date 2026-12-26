<script setup lang="ts">
import {computed, ref} from 'vue'

import {postEventHandler} from '@/api/endpoints'
import type {Driver} from '@/api/endpoints'
import type {EventHandler} from '@/api/types'
import DriverAddForm from '@/components/drivers/DriverAddForm.vue'
import {copyOfHandler, emptyFormValues, handlerForm, handlerPath} from '@/event-handlers/event-handlers'
import {useDataStore} from '@/stores/data'

import EventHandlerFields from './EventHandlerFields.vue'

const props = defineProps<{
    drivers: Driver[]
    /** Start with a copy of this one. */
    original?: EventHandler
}>()

const data = useDataStore()
const initial = props.original ? copyOfHandler(props.original, props.drivers) : emptyFormValues()
const values = ref(initial)
const errors = computed(() => handlerForm.driverErrors(values.value, props.drivers, []))
const dirty = computed(() => !handlerForm.formValuesEqual(values.value, initial, props.drivers))

async function add(): Promise<string> {
    const handler = await postEventHandler(handlerForm.addBody(values.value, props.drivers))
    // The server's event comes soon after; the page of the handler must not wait for it.
    data.setEventHandler(handler)

    return handlerPath(handler.id)
}
</script>

<template>
    <DriverAddForm
        v-slot="{tried}"
        :valid="errors.valid"
        :dirty="dirty"
        :add="add"
        :cancel-path="original ? handlerPath(original.id) : '/event-handlers'"
        test-prefix="add-handler"
    >
        <EventHandlerFields
            v-model="values"
            :drivers="drivers"
            :errors="errors"
            :show-missing="tried"
            test-prefix="add-handler"
        />
    </DriverAddForm>
</template>
