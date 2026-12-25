<script setup lang="ts">
import {getPeripheralDrivers} from '@/api/endpoints'
import DriversLoader from '@/components/drivers/DriversLoader.vue'
import PageContainer from '@/components/PageContainer.vue'
import AddPeripheralForm from '@/components/peripherals/AddPeripheralForm.vue'
import {useDrivers} from '@/drivers/drivers'
import {useDriverItem} from '@/drivers/item-page'
import {peripheralLabel, peripheralPath} from '@/peripherals/peripherals'
import {useDataStore} from '@/stores/data'
import {strings} from '@/strings'
import {usePageCrumbs} from '@/utils/page-crumbs'

const data = useDataStore()
const {drivers} = useDrivers(getPeripheralDrivers)
const {id, item: original} = useDriverItem('peripheral', () => data.peripherals, '/peripherals')

usePageCrumbs(() => [
    {label: strings.sections.peripherals, icon: 'i-bi-cpu', to: '/peripherals'},
    ...(original.value ? [{label: peripheralLabel(original.value), to: peripheralPath(original.value.id)}] : []),
    {label: strings.peripherals.form.duplicate}
])
</script>

<template>
    <PageContainer>
        <template v-if="original">
            <AddPeripheralForm
                v-if="drivers"
                :key="id!"
                :drivers="drivers"
                :original="original"
            />
            <DriversLoader v-else />
        </template>
    </PageContainer>
</template>
