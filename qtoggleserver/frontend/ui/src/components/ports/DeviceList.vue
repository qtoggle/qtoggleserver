<script setup lang="ts">
import {computed} from 'vue'

import CardGrid from '@/components/CardGrid.vue'
import LinkCard from '@/components/LinkCard.vue'
import ListToolbar from '@/components/ListToolbar.vue'
import PageContainer from '@/components/PageContainer.vue'
import {useDataStore} from '@/stores/data'
import {deviceEntries} from '@/ports/devices'
import {portCountText, portCounts} from '@/ports/ports'
import {SHOW_OFFLINE_DEVICES_PREF, showOfflineDevices} from '@/ports/prefs'
import {strings} from '@/strings'
import {useListState} from '@/utils/list-state'
import {searchRegExp} from '@/utils/search'

import StatusDot from './StatusDot.vue'

const data = useDataStore()
const search = useListState('port-devices:search', '')

const showOffline = computed({
    get: () => showOfflineDevices(data.getPref(SHOW_OFFLINE_DEVICES_PREF)),
    set: value => data.setPref(SHOW_OFFLINE_DEVICES_PREF, value)
})

const counts = computed(() => portCounts(Object.values(data.ports), data.slaves, data.mainDevice?.name ?? ''))

const items = computed(() => {
    if (!data.mainDevice) {
        return []
    }
    const re = searchRegExp(search.value)
    return deviceEntries(data.mainDevice, Object.values(data.slaves), showOffline.value)
        .filter(entry => !re || re.test(`${entry.label} ${entry.name}`))
})
</script>

<template>
    <PageContainer>
        <ListToolbar>
            <template #search>
                <UInput
                    v-model="search"
                    icon="i-bi-search"
                    :placeholder="strings.ports.searchDevices"
                    class="w-full"
                    data-testid="device-search"
                />
            </template>
            <USwitch v-model="showOffline" :label="strings.ports.offlineDevices" data-testid="show-offline" />
        </ListToolbar>
        <p v-if="!items.length" class="py-8 text-muted">
            {{ strings.ports.noDevices }}
        </p>
        <CardGrid v-else>
            <LinkCard
                v-for="item in items"
                :key="item.name"
                :to="`/ports/${encodeURIComponent(item.name)}`"
                :data-device="item.name"
            >
                <span class="flex items-center gap-2.5">
                    <StatusDot :status="item.status" />
                    <span class="flex min-h-10 min-w-0 flex-col justify-center">
                        <span class="truncate font-normal">{{ item.label }}</span>
                        <span v-if="item.label !== item.name" class="truncate text-xs text-muted">{{ item.name }}</span>
                    </span>
                </span>
                <span class="flex items-center gap-2 text-sm text-toned">
                    <UIcon name="i-bi-plug" class="size-4 shrink-0 text-muted" />
                    <span class="truncate">{{ portCountText(counts[item.name] ?? 0) }}</span>
                </span>
            </LinkCard>
        </CardGrid>
    </PageContainer>
</template>
