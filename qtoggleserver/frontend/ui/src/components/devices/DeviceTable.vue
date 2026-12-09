<script setup lang="ts">
import {computed, ref} from 'vue'
import {useRouter} from 'vue-router'

import CardGrid from '@/components/CardGrid.vue'
import LinkCard from '@/components/LinkCard.vue'
import ListToolbar from '@/components/ListToolbar.vue'
import PageContainer from '@/components/PageContainer.vue'
import StatusDot from '@/components/ports/StatusDot.vue'
import {DISCOVER_PATH} from '@/devices/discover'
import {useOpenNewDevice} from '@/devices/open-new'
import {deviceRows, rowSearchText, SHOW_DISABLED_PREF, SHOW_OFFLINE_PREF, showByPref} from '@/devices/table'
import {portCountText, portCounts} from '@/ports/ports'
import {useDataStore} from '@/stores/data'
import {strings} from '@/strings'
import {useListState} from '@/utils/list-state'
import {searchRegExp} from '@/utils/search'
import {useDialogHistory} from '@/utils/dialog-history'

import AddDeviceForm from './AddDeviceForm.vue'

const t = strings.devices

const data = useDataStore()
const router = useRouter()
const toast = useToast()
const search = useListState('devices:search', '')
const addOpen = ref(false)
useDialogHistory(() => addOpen.value, () => {
    addOpen.value = false
})

const showOffline = computed({
    get: () => showByPref(data.getPref(SHOW_OFFLINE_PREF)),
    set: value => data.setPref(SHOW_OFFLINE_PREF, value)
})
const showDisabled = computed({
    get: () => showByPref(data.getPref(SHOW_DISABLED_PREF)),
    set: value => data.setPref(SHOW_DISABLED_PREF, value)
})

const rows = computed(() => {
    const re = searchRegExp(search.value)

    return deviceRows(Object.values(data.slaves), showOffline.value, showDisabled.value)
        .filter(row => !re || re.test(rowSearchText(row)))
})

const counts = computed(() => portCounts(Object.values(data.ports), data.slaves, data.mainDevice?.name ?? ''))

const openNewDevice = useOpenNewDevice()

// The device shows up in the store with the server's `slave-device-add` event, which may come after the answer.
function added(name: string): void {
    addOpen.value = false
    toast.add({title: t.addForm.added, color: 'success'})
    openNewDevice(name)
}

function discover(): void {
    addOpen.value = false
    void router.push(DISCOVER_PATH)
}
</script>

<template>
    <PageContainer>
        <ListToolbar>
            <template #search>
                <UInput
                    v-model="search"
                    icon="i-bi-search"
                    :placeholder="t.search"
                    class="w-full"
                    data-testid="device-search"
                />
            </template>
            <USwitch v-model="showOffline" :label="t.offlineDevices" data-testid="show-offline" />
            <USwitch
                v-if="showOffline"
                v-model="showDisabled"
                :label="t.disabledDevices"
                data-testid="show-disabled"
            />
            <UModal v-model:open="addOpen" :title="t.addForm.title">
                <UButton icon="i-bi-plus" :label="t.add" data-testid="add-device" />
                <template #body>
                    <AddDeviceForm @added="added" @cancel="addOpen = false" @discover="discover" />
                </template>
            </UModal>
        </ListToolbar>
        <p v-if="!Object.keys(data.slaves).length" class="py-8 text-muted" data-testid="no-devices">
            {{ t.none }}
        </p>
        <p v-else-if="!rows.length" class="py-8 text-muted">
            {{ t.noMatches }}
        </p>
        <CardGrid v-else data-testid="device-table">
            <LinkCard
                v-for="row in rows"
                :key="row.name"
                :to="`/devices/${encodeURIComponent(row.name)}`"
                :data-device="row.name"
            >
                <span class="flex items-center gap-2.5">
                    <StatusDot :status="row.status" />
                    <span class="flex min-h-10 min-w-0 flex-col justify-center">
                        <span class="truncate font-normal">{{ row.label }}</span>
                        <span v-if="row.label !== row.name" class="truncate text-xs text-muted">{{ row.name }}</span>
                    </span>
                </span>
                <span class="flex flex-col gap-1 text-sm text-toned">
                    <span v-if="row.address" class="flex items-center gap-2" :title="t.columns.address">
                        <UIcon name="i-bi-router" class="size-4 shrink-0 text-muted" />
                        <span class="truncate" data-cell="address">{{ row.address }}</span>
                    </span>
                    <span v-if="row.firmware" class="flex items-center gap-2" :title="t.columns.firmware">
                        <UIcon name="i-bi-cpu" class="size-4 shrink-0 text-muted" />
                        <span class="truncate" data-cell="firmware">{{ row.firmware }}</span>
                    </span>
                    <span v-if="row.vendor" class="flex items-center gap-2" :title="t.columns.vendor">
                        <UIcon name="i-bi-building" class="size-4 shrink-0 text-muted" />
                        <span class="truncate" data-cell="vendor">{{ row.vendor }}</span>
                    </span>
                    <span class="flex items-center gap-2">
                        <UIcon name="i-bi-plug" class="size-4 shrink-0 text-muted" />
                        <span class="truncate" data-cell="ports">{{ portCountText(counts[row.name] ?? 0) }}</span>
                    </span>
                </span>
            </LinkCard>
        </CardGrid>
    </PageContainer>
</template>
