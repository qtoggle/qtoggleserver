<script setup lang="ts">
import DriversLoader from '@/components/drivers/DriversLoader.vue'
import AddEventHandlerForm from '@/components/event-handlers/AddEventHandlerForm.vue'
import PageContainer from '@/components/PageContainer.vue'
import {useInstanceDrivers} from '@/driver-profiles/drivers'
import {useDriverItem} from '@/drivers/item-page'
import {handlerLabel, handlerPath} from '@/event-handlers/event-handlers'
import {useDataStore} from '@/stores/data'
import {strings} from '@/strings'
import {usePageCrumbs} from '@/utils/page-crumbs'

const data = useDataStore()
const {drivers} = useInstanceDrivers('event-handler')
const {id, item: original} = useDriverItem('handler', () => data.eventHandlers, '/event-handlers')

usePageCrumbs(() => [
    {label: strings.sections.eventHandlers, icon: 'i-bi-lightning', to: '/event-handlers'},
    ...(original.value ? [{label: handlerLabel(original.value), to: handlerPath(original.value.id)}] : []),
    {label: strings.eventHandlers.form.duplicate}
])
</script>

<template>
    <PageContainer>
        <template v-if="original">
            <AddEventHandlerForm
                v-if="drivers"
                :key="id!"
                :drivers="drivers"
                :original="original"
            />
            <DriversLoader v-else />
        </template>
    </PageContainer>
</template>
