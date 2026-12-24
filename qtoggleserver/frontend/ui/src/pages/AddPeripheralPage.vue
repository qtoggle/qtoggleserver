<script setup lang="ts">
import PageContainer from '@/components/PageContainer.vue'
import AddPeripheralForm from '@/components/peripherals/AddPeripheralForm.vue'
import DriversLoader from '@/components/peripherals/DriversLoader.vue'
import {usePeripheralDrivers} from '@/peripherals/drivers'
import {strings} from '@/strings'
import {usePageCrumbs} from '@/utils/page-crumbs'

const {drivers} = usePeripheralDrivers()

usePageCrumbs(() => [
    {label: strings.sections.peripherals, icon: 'i-bi-cpu', to: '/peripherals'}, {label: strings.peripherals.add}
])
</script>

<template>
    <PageContainer>
        <AddPeripheralForm v-if="drivers" :drivers="drivers" />
        <DriversLoader v-else />
    </PageContainer>
</template>
