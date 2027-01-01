<script setup lang="ts">
import {computed, ref, watch} from 'vue'
import {useRoute, useRouter} from 'vue-router'

import PortForm from '@/components/ports/PortForm.vue'
import PageContainer from '@/components/PageContainer.vue'
import {config} from '@/config'
import {useFollowRename} from '@/ports/follow-rename'
import {buildPortTree, findGroup, groupCrumbs, portGroupSettings} from '@/ports/groups'
import {devicePorts, localId, portStatus} from '@/ports/ports'
import {useDataStore} from '@/stores/data'
import {strings} from '@/strings'
import {usePageCrumbs} from '@/utils/page-crumbs'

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
const listPath = computed(() => deviceName.value ? `/ports/${encodeURIComponent(deviceName.value)}` : '/ports')

// The groups the port sits in on its list, so the user can go back to them.
const groups = computed(() => {
    if (!port.value) {
        return []
    }
    const tree = buildPortTree(devicePorts(Object.values(data.ports), data.slaves, slave.value), slave.value?.name)
    return groupCrumbs(findGroup(tree, port.value.id), portGroupSettings(data.settings))
})

const groupHref = (key: string): string => router.resolve({path: listPath.value, query: {group: key}}).fullPath

usePageCrumbs(() => [
    {label: strings.sections.ports, icon: 'i-bi-plug', to: '/ports'},
    ...(config.slaves_enabled && deviceLabel.value ? [{label: deviceLabel.value, to: listPath.value}] : []),
    ...groups.value.map(g => ({label: g.label, to: groupHref(g.key)})),
    ...(port.value ? [{label: title.value, status: portStatus(port.value, slave.value), testid: 'port-title'}] : [])
])

// A removal that this page asked for is not an error.
const removing = ref(false)

const followRename = useFollowRename(fullId, slave)

// A snapshot may predate a newer port or slave, so wait for the server.
watch(() => data.fromServer && !port.value, (missing) => {
    if (!missing || followRename()) {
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
        <template v-if="port">
            <PortForm
                :key="port.id"
                :port="port"
                :slave="slave"
                @removing="removing = $event"
            />
        </template>
    </PageContainer>
</template>
