<script setup lang="ts">
import {getPeripheralDrivers} from '@/api/endpoints'
import DriversLoader from '@/components/drivers/DriversLoader.vue'
import PageContainer from '@/components/PageContainer.vue'
import AddPeripheralForm from '@/components/peripherals/AddPeripheralForm.vue'
import {useDrivers} from '@/drivers/drivers'
import {strings} from '@/strings'
import {usePageCrumbs} from '@/utils/page-crumbs'

const {drivers} = useDrivers(getPeripheralDrivers)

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
