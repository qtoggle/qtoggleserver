<script setup lang="ts">
import {computed, ref, watch} from 'vue'
import {useRoute, useRouter} from 'vue-router'

import PortForm from '@/components/ports/PortForm.vue'
import PageContainer from '@/components/PageContainer.vue'
import PortChips from '@/components/ports/PortChips.vue'
import StatusDot from '@/components/ports/StatusDot.vue'
import {config} from '@/config'
import {localId, portStatus} from '@/ports/ports'
import {useDataStore} from '@/stores/data'
import {strings} from '@/strings'
import {usePageTitle} from '@/utils/page-title'

const data = useDataStore()
const route = useRoute()
const router = useRouter()
const toast = useToast()

const param = (name: string): string | null => {
    const value = route.params[name]
    return typeof value === 'string' ? value : null
}
const deviceName = computed(() => param('device'))
const isMain = computed(() => !!deviceName.value && deviceName.value === data.mainDevice?.name)
const slave = computed(() => (deviceName.value && data.slaves[deviceName.value]) || null)
const fullId = computed(() => {
    const id = param('port')
    if (!id) {
        return null
    }

    return isMain.value ? id : slave.value ? `${slave.value.name}.${id}` : null
})
const port = computed(() => (fullId.value && data.ports[fullId.value]) || null)

const deviceLabel = computed(() => isMain.value
    ? data.mainDevice?.display_name || data.mainDevice?.name
    : slave.value?.attrs?.display_name || slave.value?.name)
const title = computed(() => port.value ? port.value.display_name || localId(port.value.id, slave.value) : '')
usePageTitle(() => title.value)
const listPath = computed(() => deviceName.value ? `/ports/${encodeURIComponent(deviceName.value)}` : '/ports')

const breadcrumbs = computed(() => [
    {label: strings.sections.ports, icon: 'i-bi-plug', to: '/ports'},
    ...(config.slaves_enabled && deviceLabel.value ? [{label: deviceLabel.value, to: listPath.value}] : []),
    ...(title.value ? [{label: title.value}] : [])
])

// A removal that this page asked for is not an error.
const removing = ref(false)

// A snapshot may predate a newer port or slave, so wait for the server.
watch(() => data.fromServer && !port.value, (missing) => {
    if (!missing) {
        return
    }
    if (!removing.value) {
        toast.add({title: strings.pageNotFound, color: 'error'})
    }
    void router.replace(isMain.value || slave.value ? listPath.value : '/ports')
}, {immediate: true})
</script>

<template>
    <PageContainer>
        <UBreadcrumb :items="breadcrumbs" data-testid="breadcrumbs" />
        <template v-if="port">
            <h1 class="flex items-center gap-2 text-xl font-semibold" data-testid="port-title">
                <StatusDot :status="portStatus(port, slave)" />
                <PortChips
                    :type="port.type"
                    :writable="!!port.writable"
                    :virtual="!!port.virtual"
                    size="md"
                />
                <span class="min-w-0 truncate">{{ title }}</span>
            </h1>
            <PortForm
                :key="port.id"
                :port="port"
                :slave="slave"
                @removing="removing = $event"
            />
        </template>
    </PageContainer>
</template>
