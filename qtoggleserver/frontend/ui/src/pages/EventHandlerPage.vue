<script setup lang="ts">
import DriversLoader from '@/components/drivers/DriversLoader.vue'
import EventHandlerForm from '@/components/event-handlers/EventHandlerForm.vue'
import PageContainer from '@/components/PageContainer.vue'
import {useInstanceDrivers} from '@/driver-profiles/drivers'
import {useDriverItem} from '@/drivers/item-page'
import {handlerLabel, handlerStatus} from '@/event-handlers/event-handlers'
import {useDataStore} from '@/stores/data'
import {strings} from '@/strings'
import {usePageCrumbs} from '@/utils/page-crumbs'

const data = useDataStore()
const {drivers, reload: reloadDrivers} = useInstanceDrivers('event-handler')
const {id, item: handler, leaving} = useDriverItem('handler', () => data.eventHandlers, '/event-handlers')

usePageCrumbs(() => [
    {label: strings.sections.eventHandlers, icon: 'i-bi-lightning', to: '/event-handlers'},
    ...(handler.value
        ? [{label: handlerLabel(handler.value), status: handlerStatus(handler.value), testid: 'handler-title'}]
        : [])
])
</script>

<template>
    <PageContainer>
        <template v-if="handler">
            <EventHandlerForm
                v-if="drivers"
                :key="id!"
                :handler="handler"
                :drivers="drivers"
                :reload-drivers="reloadDrivers"
                @leaving="leaving = $event"
            />
            <DriversLoader v-else />
        </template>
    </PageContainer>
</template>
