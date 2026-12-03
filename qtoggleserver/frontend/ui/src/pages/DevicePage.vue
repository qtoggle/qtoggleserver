<script setup lang="ts">
import {computed, ref, watch} from 'vue'
import {useRoute, useRouter} from 'vue-router'

import type {SlaveDevice} from '@/api/types'
import DeviceForm from '@/components/devices/DeviceForm.vue'
import PageContainer from '@/components/PageContainer.vue'
import StatusDot from '@/components/ports/StatusDot.vue'
import {slaveStatus} from '@/ports/devices'
import {useDataStore} from '@/stores/data'
import {strings} from '@/strings'
import {usePageTitle} from '@/utils/page-title'

const data = useDataStore()
const route = useRoute()
const router = useRouter()
const toast = useToast()

const deviceName = computed(() => {
    const param = route.params.device
    return typeof param === 'string' ? param : null
})

// A removal or rename that this page asked for is not an error, and the form must stay until it is done.
const leaving = ref(false)
const lastSlave = ref<SlaveDevice | null>(null)
// Before the watcher below, so a new device starts clean once a rename has been followed here.
watch(deviceName, () => {
    leaving.value = false
    lastSlave.value = null
})
// Only a device that exists: during a rename the old one goes away before the page has moved to the new one.
watch(() => deviceName.value && data.slaves[deviceName.value], (slave) => {
    if (slave) {
        lastSlave.value = slave
    }
}, {immediate: true})

const slave = computed(() => {
    const current = deviceName.value ? data.slaves[deviceName.value] : null
    return current ?? (leaving.value ? lastSlave.value : null)
})
const title = computed(() => slave.value ? slave.value.attrs?.display_name || slave.value.name : '')

usePageTitle(() => title.value)

const breadcrumbs = computed(() => [
    {label: strings.sections.devices, icon: 'i-bi-hdd-network', to: '/devices'},
    ...(title.value ? [{label: title.value}] : [])
])

// A snapshot may predate a newer slave, so wait for the server.
watch(() => data.fromServer && !slave.value, (missing) => {
    if (!missing) {
        return
    }
    if (!leaving.value) {
        toast.add({title: strings.pageNotFound, color: 'error'})
    }
    void router.replace('/devices')
}, {immediate: true})
</script>

<template>
    <PageContainer>
        <UBreadcrumb :items="breadcrumbs" data-testid="breadcrumbs" />
        <template v-if="slave">
            <h1 class="flex items-center gap-2 text-xl font-semibold" data-testid="device-title">
                <StatusDot :status="slaveStatus(slave)" />
                <span class="min-w-0 truncate">{{ title }}</span>
            </h1>
            <DeviceForm
                :key="deviceName!"
                :slave="slave"
                @leaving="leaving = $event"
            />
        </template>
    </PageContainer>
</template>
