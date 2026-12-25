<script setup lang="ts">
import {computed} from 'vue'

import {getPeripheralDrivers} from '@/api/endpoints'
import DriversLoader from '@/components/drivers/DriversLoader.vue'
import PeripheralForm from '@/components/peripherals/PeripheralForm.vue'
import PageContainer from '@/components/PageContainer.vue'
import {useDrivers} from '@/drivers/drivers'
import {useDriverItem} from '@/drivers/item-page'
import {peripheralLabel, peripheralStatus} from '@/peripherals/peripherals'
import {useDataStore} from '@/stores/data'
import {strings} from '@/strings'
import {usePageCrumbs} from '@/utils/page-crumbs'

const data = useDataStore()
const {drivers, reload: reloadDrivers} = useDrivers(getPeripheralDrivers)
const {id, item: peripheral, leaving} = useDriverItem('peripheral', () => data.peripherals, '/peripherals')
const title = computed(() => peripheral.value ? peripheralLabel(peripheral.value) : '')

usePageCrumbs(() => [
    {label: strings.sections.peripherals, icon: 'i-bi-cpu', to: '/peripherals'},
    ...(peripheral.value
        ? [{label: title.value, status: peripheralStatus(peripheral.value), testid: 'peripheral-title'}]
        : [])
])
</script>

<template>
    <PageContainer>
        <template v-if="peripheral">
            <PeripheralForm
                v-if="drivers"
                :key="id!"
                :peripheral="peripheral"
                :drivers="drivers"
                :reload-drivers="reloadDrivers"
                @leaving="leaving = $event"
            />
            <DriversLoader v-else />
        </template>
    </PageContainer>
</template>
