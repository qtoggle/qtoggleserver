<script setup lang="ts">
import {computed, watch} from 'vue'
import {useRoute, useRouter} from 'vue-router'

import DeviceList from '@/components/ports/DeviceList.vue'
import PortList from '@/components/ports/PortList.vue'
import {config} from '@/config'
import {useDataStore} from '@/stores/data'
import {strings} from '@/strings'
import {usePageCrumbs} from '@/utils/page-crumbs'
import {usePageTitle} from '@/utils/page-title'

const data = useDataStore()
const route = useRoute()
const router = useRouter()
const toast = useToast()

const deviceName = computed(() => {
    const param = route.params.device
    return typeof param === 'string' ? param : null
})
const isMain = computed(() => !!deviceName.value && deviceName.value === data.mainDevice?.name)
const slave = computed(() => (deviceName.value && data.slaves[deviceName.value]) || null)
const known = computed(() => isMain.value || !!slave.value)
const deviceLabel = computed(() => isMain.value
    ? data.mainDevice?.display_name || data.mainDevice?.name
    : slave.value?.attrs?.display_name || slave.value?.name)
usePageTitle(() => known.value ? deviceLabel.value : null)

usePageCrumbs(() => {
    // Without slaves the bar shows only the section.
    if (!config.slaves_enabled) {
        return null
    }
    return [
        {label: strings.sections.ports, icon: 'i-bi-plug', to: '/ports'},
        ...(known.value ? [{label: deviceLabel.value!, to: `/ports/${encodeURIComponent(deviceName.value!)}`}] : [])
    ]
})

// Without slaves there is only the main device, so there is nothing to choose.
watch(() => [data.loaded, route.name, data.mainDevice?.name] as const, ([loaded, name, main]) => {
    if (loaded && name === 'ports' && !config.slaves_enabled && main) {
        void router.replace(`/ports/${encodeURIComponent(main)}`)
    }
}, {immediate: true})

// A snapshot may predate a newer slave, so wait for the server.
watch(() => data.fromServer && !!deviceName.value && !known.value, (missing) => {
    if (missing) {
        toast.add({title: strings.pageNotFound, color: 'error'})
        void router.replace('/ports')
    }
}, {immediate: true})
</script>

<template>
    <div class="flex min-h-full shrink-0 flex-col gap-4">
        <template v-if="data.loaded">
            <PortList v-if="known" :key="deviceName!" :slave="slave" />
            <DeviceList v-else-if="!deviceName && config.slaves_enabled" />
        </template>
    </div>
</template>
