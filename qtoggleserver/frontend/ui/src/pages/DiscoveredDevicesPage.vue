<script setup lang="ts">
import {computed, onMounted, onUnmounted, ref} from 'vue'

import {inBackground} from '@/api/client'
import {deleteDiscovered, getDiscovered, patchDiscoveredDevice, postSlaveDevice} from '@/api/endpoints'
import type {DiscoveredDevice} from '@/api/endpoints'
import {APIError} from '@/api/errors'
import AdoptForm from '@/components/devices/AdoptForm.vue'
import ListToolbar from '@/components/ListToolbar.vue'
import PageContainer from '@/components/PageContainer.vue'
import {
    adoptAttrs, adoptedDeviceBody, discoveredRows, rowSearchText, SCAN_TIMEOUT, scanProgress
} from '@/devices/discover'
import type {AdoptSettings, DiscoveredRow} from '@/devices/discover'
import {useOpenNewDevice} from '@/devices/open-new'
import {expectEvent} from '@/sync/expected'
import {strings} from '@/strings'
import {useListState} from '@/utils/list-state'
import {usePageActions} from '@/utils/page-actions'
import {usePageCrumbs} from '@/utils/page-crumbs'
import {searchRegExp} from '@/utils/search'
import {useErrorToast} from '@/utils/use-error-toast'
import {useDialogHistory} from '@/utils/dialog-history'

const t = strings.devices.discover

const showError = useErrorToast()
const openNewDevice = useOpenNewDevice()

const devices = ref<DiscoveredDevice[]>([])
const scanning = ref(false)
const scanError = ref<string | null>(null)
const progress = ref(0)
const search = useListState('discovered:search', '')
const adoptTarget = ref<DiscoveredRow | null>(null)
const adopting = ref(new Set<string>())

const rows = computed(() => discoveredRows(devices.value))
const shownRows = computed(() => {
    const re = searchRegExp(search.value)

    return rows.value.filter(row => !re || re.test(rowSearchText(row)))
})
const adoptOpen = computed({
    get: () => adoptTarget.value != null,
    set: (open) => {
        if (!open) {
            adoptTarget.value = null
        }
    }
})
useDialogHistory(() => adoptOpen.value, () => {
    adoptOpen.value = false
})

const errorText = (e: unknown): string => e instanceof APIError ? e.pretty : String(e)

let timer: ReturnType<typeof setInterval> | null = null
let scanId = 0

function stopTimer(): void {
    if (timer) {
        clearInterval(timer)
        timer = null
    }
}

async function scan(): Promise<void> {
    const id = ++scanId
    const started = Date.now()
    scanning.value = true
    scanError.value = null
    devices.value = []
    progress.value = 0
    stopTimer()
    timer = setInterval(() => {
        progress.value = scanProgress(Date.now() - started)
    }, 100)
    try {
        // The page shows the scan's own progress, so the request line stays out of it.
        const found = await inBackground(() => getDiscovered(SCAN_TIMEOUT))
        if (id === scanId) {
            devices.value = found
        }
    }
    catch (e) {
        if (id === scanId) {
            scanError.value = errorText(e)
        }
    }
    finally {
        if (id === scanId) {
            stopTimer()
            scanning.value = false
        }
    }
}

// A refresh first drops the server's result, or it would answer with the old one.
async function refresh(): Promise<void> {
    scanId++
    try {
        await deleteDiscovered()
    }
    catch (e) {
        scanError.value = errorText(e)
        scanning.value = false
        stopTimer()
        return
    }
    await scan()
}

async function adopt(row: DiscoveredRow, settings: AdoptSettings): Promise<void> {
    adoptTarget.value = null
    adopting.value = new Set(adopting.value).add(row.name)
    let expected: {cancel(): void} | null = null
    try {
        const configured = await patchDiscoveredDevice(row.name, adoptAttrs(settings, row.device))
        const body = adoptedDeviceBody(configured, settings.useIpAddresses)
        expected = expectEvent('slave-device-add', {
            scheme: body.scheme, host: body.host, port: body.port, path: body.path
        })
        const response = await postSlaveDevice(body)
        devices.value = devices.value.filter(d => d !== row.device)
        openNewDevice((response as {name?: string} | null)?.name || row.name)
    }
    catch (e) {
        expected?.cancel()
        showError(e, t.adoptFailed)
    }
    finally {
        const left = new Set(adopting.value)
        left.delete(row.name)
        adopting.value = left
    }
}

onMounted(scan)

onUnmounted(() => {
    scanId++
    stopTimer()
    deleteDiscovered().catch(() => undefined)
})

usePageCrumbs(() => [
    {label: strings.sections.devices, icon: 'i-bi-router', to: '/devices'},
    {label: t.title}
])
usePageActions(() => [{
    label: t.refresh, icon: 'i-bi-arrow-clockwise', button: 'neutral', clearIcon: true, disabled: scanning.value,
    testid: 'discover-refresh', onSelect: refresh
}])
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
                    data-testid="discover-search"
                />
            </template>
        </ListToolbar>
        <div v-if="scanning" class="flex flex-col gap-2 py-8" data-testid="discover-progress">
            <p class="text-center text-muted">
                {{ t.scanning }}
            </p>
            <UProgress :model-value="progress" />
        </div>
        <div v-else-if="scanError" class="flex flex-col items-center gap-3 py-8" data-testid="discover-error">
            <p class="text-error">
                {{ t.scanFailed }} {{ scanError }}
            </p>
            <UButton
                :label="t.retry"
                color="neutral"
                variant="outline"
                @click="refresh"
            />
        </div>
        <div v-else-if="!rows.length" class="py-8 text-center" data-testid="discover-none">
            <p class="text-muted">
                {{ t.none }}
            </p>
            <p class="text-sm text-dimmed">
                {{ t.noneHint }}
            </p>
        </div>
        <p v-else-if="!shownRows.length" class="py-8 text-center text-muted">
            {{ t.noMatches }}
        </p>
        <div v-else data-testid="discover-table">
            <div
                class="hidden grid-cols-[minmax(0,2fr)_minmax(0,2fr)_auto] gap-4 px-2 pb-2 text-xs font-medium
                    text-muted md:grid"
            >
                <span>{{ t.columns.name }}</span>
                <span>{{ t.columns.id }}</span>
                <span class="w-28" />
            </div>
            <ul class="flex flex-col divide-y divide-default border-t border-default">
                <li
                    v-for="row in shownRows"
                    :key="row.name"
                    class="flex items-center gap-3 px-2 py-3
                        md:grid md:grid-cols-[minmax(0,2fr)_minmax(0,2fr)_auto] md:gap-4"
                    :data-device="row.name"
                >
                    <span class="flex min-w-0 flex-1 flex-col md:contents">
                        <span class="truncate">{{ row.label }}</span>
                        <span class="truncate text-xs text-muted md:text-sm md:text-default">{{ row.name }}</span>
                    </span>
                    <UButton
                        :label="adopting.has(row.name) ? t.adopting : t.adopt"
                        :loading="adopting.has(row.name)"
                        :disabled="adopting.has(row.name)"
                        class="md:w-28 md:justify-center"
                        data-testid="discover-adopt"
                        @click="adoptTarget = row"
                    />
                </li>
            </ul>
        </div>
        <UModal v-model:open="adoptOpen" :title="t.form.title">
            <template #body>
                <AdoptForm
                    v-if="adoptTarget"
                    @submit="settings => adopt(adoptTarget!, settings)"
                    @cancel="adoptTarget = null"
                />
            </template>
        </UModal>
    </PageContainer>
</template>
