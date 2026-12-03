<script setup lang="ts">
import {computed, ref, watch} from 'vue'
import {useRoute, useRouter} from 'vue-router'

import type {Peripheral} from '@/api/types'
import PeripheralForm from '@/components/peripherals/PeripheralForm.vue'
import PageContainer from '@/components/PageContainer.vue'
import StatusDot from '@/components/ports/StatusDot.vue'
import {peripheralLabel, peripheralStatus} from '@/peripherals/peripherals'
import {useDataStore} from '@/stores/data'
import {strings} from '@/strings'
import {usePageTitle} from '@/utils/page-title'

const data = useDataStore()
const route = useRoute()
const router = useRouter()
const toast = useToast()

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
usePageTitle(() => title.value)

const breadcrumbs = computed(() => [
    {label: strings.sections.peripherals, icon: 'i-lucide-cpu', to: '/peripherals'},
    ...(title.value ? [{label: title.value}] : [])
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
        <UBreadcrumb :items="breadcrumbs" data-testid="breadcrumbs" />
        <template v-if="peripheral">
            <h1 class="flex items-center gap-2 text-xl font-semibold" data-testid="peripheral-title">
                <StatusDot :status="peripheralStatus(peripheral)" />
                <span class="min-w-0 truncate">{{ title }}</span>
            </h1>
            <PeripheralForm :key="peripheralId!" :peripheral="peripheral" @leaving="leaving = $event" />
        </template>
    </PageContainer>
</template>
