<script setup lang="ts">
import DriversLoader from '@/components/drivers/DriversLoader.vue'
import AddEventHandlerForm from '@/components/event-handlers/AddEventHandlerForm.vue'
import PageContainer from '@/components/PageContainer.vue'
import {useInstanceDrivers} from '@/driver-profiles/drivers'
import {strings} from '@/strings'
import {usePageCrumbs} from '@/utils/page-crumbs'

const {drivers} = useInstanceDrivers('event-handler')

usePageCrumbs(() => [
    {label: strings.sections.eventHandlers, icon: 'i-bi-lightning', to: '/event-handlers'},
    {label: strings.eventHandlers.add}
])
</script>

<template>
    <PageContainer>
        <AddEventHandlerForm v-if="drivers" :drivers="drivers" />
        <DriversLoader v-else />
    </PageContainer>
</template>
