<script setup lang="ts">
import {computed, onUnmounted, ref, watch} from 'vue'
import {useRouter} from 'vue-router'

import StatusDot from '@/components/ports/StatusDot.vue'
import {deviceRows, rowSearchText, SHOW_DISABLED_PREF, SHOW_OFFLINE_PREF, showByPref} from '@/devices/table'
import {useDataStore} from '@/stores/data'
import {strings} from '@/strings'
import {searchRegExp} from '@/utils/search'

import AddDeviceForm from './AddDeviceForm.vue'

const t = strings.devices

const data = useDataStore()
const router = useRouter()
const search = ref('')
const addOpen = ref(false)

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

/** How long to wait for the server to announce a new device, in milliseconds. */
const OPEN_NEW_DEVICE_TIMEOUT = 10 * 1000
let stopWaiting: (() => void) | null = null

// The device shows up in the store with the server's `slave-device-add` event, which may come after the answer.
function added(name: string): void {
    addOpen.value = false
    useToast().add({title: t.addForm.added, color: 'success'})

    stopWaiting?.()
    const open = (): void => {
        stopWaiting?.()
        void router.push(`/devices/${encodeURIComponent(name)}`)
    }
    if (!name) {
        return
    }
    if (data.slaves[name]) {
        open()
        return
    }
    const stopWatch = watch(() => data.slaves[name], (slave) => {
        if (slave) {
            open()
        }
    })
    const timer = setTimeout(() => stopWaiting?.(), OPEN_NEW_DEVICE_TIMEOUT)
    stopWaiting = () => {
        stopWatch()
        clearTimeout(timer)
        stopWaiting = null
    }
}

onUnmounted(() => stopWaiting?.())
</script>

<template>
    <div class="mx-auto flex w-full max-w-4xl flex-col gap-3">
        <div class="flex flex-wrap items-center gap-x-4 gap-y-3">
            <UInput
                v-model="search"
                icon="i-lucide-search"
                :placeholder="t.search"
                class="min-w-48 flex-1"
                data-testid="device-search"
            />
            <USwitch v-model="showOffline" :label="t.offlineDevices" data-testid="show-offline" />
            <USwitch
                v-if="showOffline"
                v-model="showDisabled"
                :label="t.disabledDevices"
                data-testid="show-disabled"
            />
            <UModal v-model:open="addOpen" :title="t.addForm.title">
                <UButton icon="i-lucide-plus" :label="t.add" data-testid="add-device" />
                <template #body>
                    <AddDeviceForm @added="added" @cancel="addOpen = false" />
                </template>
            </UModal>
        </div>
        <p v-if="!Object.keys(data.slaves).length" class="py-8 text-center text-muted" data-testid="no-devices">
            {{ t.none }}
        </p>
        <p v-else-if="!rows.length" class="py-8 text-center text-muted">
            {{ t.noMatches }}
        </p>
        <div v-else data-testid="device-table">
            <div
                class="hidden grid-cols-[minmax(0,2fr)_minmax(0,1.2fr)_minmax(0,1.2fr)_minmax(0,1fr)] gap-4 px-2 pb-2
                    text-xs font-medium text-muted md:grid"
            >
                <span>{{ t.columns.device }}</span>
                <span>{{ t.columns.address }}</span>
                <span>{{ t.columns.vendor }}</span>
                <span>{{ t.columns.firmware }}</span>
            </div>
            <nav class="flex flex-col divide-y divide-default border-t border-default">
                <RouterLink
                    v-for="row in rows"
                    :key="row.name"
                    :to="`/devices/${encodeURIComponent(row.name)}`"
                    class="flex items-center gap-3 rounded-md px-2 py-3 hover:bg-elevated
                        md:grid md:grid-cols-[minmax(0,2fr)_minmax(0,1.2fr)_minmax(0,1.2fr)_minmax(0,1fr)] md:gap-4"
                    :data-device="row.name"
                >
                    <span class="flex min-w-0 flex-1 items-center gap-3">
                        <StatusDot :status="row.status" />
                        <span class="flex min-w-0 flex-col">
                            <span class="truncate">{{ row.label }}</span>
                            <span v-if="row.label !== row.name" class="truncate text-xs text-muted">
                                {{ row.name }}
                            </span>
                            <span class="truncate text-xs text-muted md:hidden" data-cell="summary">
                                {{ [row.address, row.vendor, row.firmware].filter(Boolean).join(' · ') }}
                            </span>
                        </span>
                    </span>
                    <span class="hidden truncate md:block" data-cell="address">{{ row.address }}</span>
                    <span class="hidden truncate md:block" data-cell="vendor">{{ row.vendor }}</span>
                    <span class="hidden truncate md:block" data-cell="firmware">{{ row.firmware }}</span>
                </RouterLink>
            </nav>
        </div>
    </div>
</template>
