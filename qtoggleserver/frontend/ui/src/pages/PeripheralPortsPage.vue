<script setup lang="ts">
import {computed} from 'vue'

import type {Port} from '@/api/types'
import PageContainer from '@/components/PageContainer.vue'
import PortEntryList from '@/components/ports/PortEntryList.vue'
import {useDriverItem} from '@/drivers/item-page'
import {peripheralLabel, peripheralStatus} from '@/peripherals/peripherals'
import {portPath} from '@/ports/ports'
import {useDataStore} from '@/stores/data'
import {strings} from '@/strings'
import {formatText} from '@/utils/format'
import {usePageCrumbs} from '@/utils/page-crumbs'

const t = strings.peripherals.ports

const data = useDataStore()
const {item: peripheral} = useDriverItem(
    'peripheral', () => data.peripherals, '/peripherals', () => data.renamedPeripherals
)
const title = computed(() => peripheral.value ? peripheralLabel(peripheral.value) : '')
// A port can go away a moment before the peripheral's update does.
const ports = computed(() => (peripheral.value?.ports ?? []).map(id => data.ports[id]).filter((p): p is Port => !!p))

const crumbs = computed(() => [
    {label: strings.sections.peripherals, icon: 'i-bi-cpu', to: '/peripherals'},
    ...(peripheral.value
        ? [{
                label: title.value, to: `/peripherals/${encodeURIComponent(peripheral.value.id)}`,
                status: peripheralStatus(peripheral.value), testid: 'peripheral-title'
            }]
        : []),
    {label: t.title, title: title.value ? formatText(t.pageTitle, {peripheral: title.value}) : undefined}
])
usePageCrumbs(() => crumbs.value)

const pathOf = (id: string): string => portPath(id, data.slaves, data.mainDevice?.name ?? '')
</script>

<template>
    <PageContainer>
        <PortEntryList
            v-if="peripheral"
            :key="peripheral.id"
            :ports="ports"
            :root-prefix="peripheral.name ?? undefined"
            :crumbs="crumbs"
            :slave="null"
            :list-key="`peripheral-ports:${peripheral.id}`"
            :port-path="pathOf"
            :empty-text="ports.length ? undefined : t.none"
        />
    </PageContainer>
</template>
