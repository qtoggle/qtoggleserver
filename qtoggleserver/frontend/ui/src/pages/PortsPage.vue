<script setup lang="ts">
import {computed, watch} from 'vue'
import {useRoute, useRouter} from 'vue-router'

import DeviceList from '@/components/ports/DeviceList.vue'
import PortList from '@/components/ports/PortList.vue'
import {config} from '@/config'
import {useFollowSlaveRename} from '@/ports/follow-rename'
import {useDataStore} from '@/stores/data'
import {strings} from '@/strings'
import {usePageCrumbs} from '@/utils/page-crumbs'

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

const portsCrumb = {label: strings.sections.ports, icon: 'i-bi-plug', to: '/ports'}
const deviceCrumb = computed(() => known.value
    ? {label: deviceLabel.value!, to: `/ports/${encodeURIComponent(deviceName.value!)}`}
    : null)
const crumbs = computed(() => deviceCrumb.value ? [portsCrumb, deviceCrumb.value] : [portsCrumb])

// Without slaves the bar shows only the section, which stands for the main device's list.
usePageCrumbs(() => config.slaves_enabled ? crumbs.value : null)
const listCrumbs = computed(() => config.slaves_enabled
    ? crumbs.value
    : [{...portsCrumb, to: deviceCrumb.value?.to ?? portsCrumb.to}])

// Without slaves there is only the main device, so there is nothing to choose.
watch(() => [data.loaded, route.name, data.mainDevice?.name] as const, ([loaded, name, main]) => {
    if (loaded && name === 'ports' && !config.slaves_enabled && main) {
        void router.replace(`/ports/${encodeURIComponent(main)}`)
    }
}, {immediate: true})

const followRename = useFollowSlaveRename()

// A snapshot may predate a newer slave, so wait for the server.
watch(() => data.fromServer && !!deviceName.value && !known.value, (missing) => {
    if (missing && !followRename()) {
        toast.add({title: strings.pageNotFound, color: 'error'})
        void router.replace('/ports')
    }
}, {immediate: true})
</script>

<template>
    <div class="flex min-h-full shrink-0 flex-col gap-4">
        <template v-if="data.loaded">
            <PortList
                v-if="known"
                :key="deviceName!"
                :slave="slave"
                :crumbs="listCrumbs"
            />
            <DeviceList v-else-if="!deviceName && config.slaves_enabled" />
        </template>
    </div>
</template>
