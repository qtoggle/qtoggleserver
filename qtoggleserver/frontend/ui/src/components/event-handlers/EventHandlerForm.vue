<script setup lang="ts">
import {deleteEventHandler, getEventHandlers, patchEventHandler} from '@/api/endpoints'
import type {Driver} from '@/api/endpoints'
import type {EventHandler} from '@/api/types'
import DriverEditForm from '@/components/drivers/DriverEditForm.vue'
import {formValuesFrom, handlerForm, handlerLabel, handlerPath} from '@/event-handlers/event-handlers'
import {useDataStore} from '@/stores/data'
import {strings} from '@/strings'

import EventHandlerFields from './EventHandlerFields.vue'

defineProps<{
    handler: EventHandler
    drivers: Driver[]
    reloadDrivers: () => Promise<void>
}>()
const emit = defineEmits<{leaving: [leaving: boolean]}>()

const data = useDataStore()

async function refresh(): Promise<void> {
    data.setEventHandlers(await getEventHandlers())
}
</script>

<template>
    <DriverEditForm
        v-slot="{values, update, saved, tried, unknownParams}"
        :item="handler"
        :label="handlerLabel(handler)"
        :drivers="drivers"
        :reload-drivers="reloadDrivers"
        :logic="handlerForm"
        :values-from="formValuesFrom"
        :is-valid="(values, saved) => handlerForm.driverErrors(values, drivers, [], saved).valid"
        :change="body => patchEventHandler(handler.id, body)"
        :remove="() => deleteEventHandler(handler.id)"
        :refresh="refresh"
        :path-of="handlerPath"
        list-path="/event-handlers"
        profile-kind="event-handler"
        :texts="strings.eventHandlers.form"
        test-prefix="handler"
        @leaving="emit('leaving', $event)"
    >
        <EventHandlerFields
            :model-value="values"
            :drivers="drivers"
            :errors="handlerForm.driverErrors(values, drivers, [], saved)"
            :show-missing="tried"
            :unknown-params="unknownParams"
            test-prefix="handler"
            @update:model-value="update"
        />
    </DriverEditForm>
</template>
