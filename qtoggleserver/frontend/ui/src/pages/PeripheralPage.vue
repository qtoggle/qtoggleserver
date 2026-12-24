<script setup lang="ts">
import {computed, ref, watch} from 'vue'
import {useRoute, useRouter} from 'vue-router'

import type {Peripheral} from '@/api/types'
import DriversLoader from '@/components/peripherals/DriversLoader.vue'
import PeripheralForm from '@/components/peripherals/PeripheralForm.vue'
import PageContainer from '@/components/PageContainer.vue'
import {usePeripheralDrivers} from '@/peripherals/drivers'
import {peripheralLabel, peripheralStatus} from '@/peripherals/peripherals'
import {useDataStore} from '@/stores/data'
import {strings} from '@/strings'
import {usePageCrumbs} from '@/utils/page-crumbs'

const data = useDataStore()
const route = useRoute()
const router = useRouter()
const toast = useToast()
const {drivers, reload: reloadDrivers} = usePeripheralDrivers()

const peripheralId = computed(() => {
    const param = route.params.peripheral
    return typeof param === 'string' ? param : null
})

// A change or removal that this page asked for is not an error, and the form must stay until it is done.
const leaving = ref(false)
// The form that sent the flag is gone once the page shows another peripheral.
watch(peripheralId, () => {
    leaving.value = false
})
const lastPeripheral = ref<Peripheral | null>(null)
watch(() => peripheralId.value && data.peripherals[peripheralId.value], (peripheral) => {
    if (peripheral) {
        lastPeripheral.value = peripheral
    }
}, {immediate: true})

const peripheral = computed(() => {
    const current = peripheralId.value ? data.peripherals[peripheralId.value] : null
    return current ?? (leaving.value ? lastPeripheral.value : null)
})
const title = computed(() => peripheral.value ? peripheralLabel(peripheral.value) : '')

usePageCrumbs(() => [
    {label: strings.sections.peripherals, icon: 'i-bi-cpu', to: '/peripherals'},
    ...(peripheral.value
        ? [{label: title.value, status: peripheralStatus(peripheral.value), testid: 'peripheral-title'}]
        : [])
])

// A snapshot may predate a newer peripheral, so wait for the server.
watch(() => data.fromServer && !peripheral.value, (missing) => {
    if (!missing) {
        return
    }
    if (!leaving.value) {
        toast.add({title: strings.pageNotFound, color: 'error'})
    }
    void router.replace('/peripherals')
}, {immediate: true})
</script>

<template>
    <PageContainer>
        <template v-if="peripheral">
            <PeripheralForm
                v-if="drivers"
                :key="peripheralId!"
                :peripheral="peripheral"
                :drivers="drivers"
                :reload-drivers="reloadDrivers"
                @leaving="leaving = $event"
            />
            <DriversLoader v-else />
        </template>
    </PageContainer>
</template>
