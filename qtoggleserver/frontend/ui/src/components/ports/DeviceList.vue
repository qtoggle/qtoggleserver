<script setup lang="ts">
import {computed, ref} from 'vue'

import {useDataStore} from '@/stores/data'
import {deviceEntries} from '@/ports/devices'
import {SHOW_OFFLINE_DEVICES_PREF, showOfflineDevices} from '@/ports/prefs'
import {strings} from '@/strings'
import {searchRegExp} from '@/utils/search'

import StatusDot from './StatusDot.vue'

const data = useDataStore()
const search = ref('')

const showOffline = computed({
    get: () => showOfflineDevices(data.getPref(SHOW_OFFLINE_DEVICES_PREF)),
    set: value => data.setPref(SHOW_OFFLINE_DEVICES_PREF, value)
})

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
    <div class="mx-auto flex w-full max-w-xl flex-col gap-3">
        <div class="flex flex-wrap items-center gap-3">
            <UInput
                v-model="search"
                icon="i-lucide-search"
                :placeholder="strings.ports.searchDevices"
                class="min-w-48 flex-1"
                data-testid="device-search"
            />
            <USwitch v-model="showOffline" :label="strings.ports.offlineDevices" data-testid="show-offline" />
        </div>
        <p v-if="!items.length" class="py-8 text-center text-muted">
            {{ strings.ports.noDevices }}
        </p>
        <nav class="flex flex-col divide-y divide-default">
            <RouterLink
                v-for="item in items"
                :key="item.name"
                :to="`/ports/${encodeURIComponent(item.name)}`"
                class="flex items-center gap-3 rounded-md px-2 py-3 hover:bg-elevated"
                :data-device="item.name"
            >
                <StatusDot :status="item.status" />
                <span class="flex min-w-0 flex-1 flex-col">
                    <span class="truncate">{{ item.label }}</span>
                    <span v-if="item.label !== item.name" class="truncate text-xs text-muted">{{ item.name }}</span>
                </span>
            </RouterLink>
        </nav>
    </div>
</template>
