<script setup lang="ts">
import {computed, onUnmounted, ref, watch} from 'vue'

import {inBackground} from '@/api/client'
import {getFirmware, patchFirmware} from '@/api/endpoints'
import {APIError} from '@/api/errors'
import {checkUpdate, firmwareState, isInProgress, POLL_INTERVAL} from '@/devices/tools/firmware'
import type {FirmwareStatus} from '@/devices/tools/firmware'
import {slaveOf} from '@/devices/tools/target'
import type {ToolsTarget} from '@/devices/tools/target'
import {strings} from '@/strings'
import {useDialogHistory} from '@/utils/dialog-history'

const props = defineProps<{target: ToolsTarget}>()
const open = defineModel<boolean>('open', {required: true})
useDialogHistory(() => open.value, () => {
    open.value = false
})

const t = strings.devices.tools
const d = t.firmwareDialog

const toast = useToast()

const currentVersion = ref('')
const latestVersion = ref('')
const releaseDate = ref('')
const status = ref<FirmwareStatus | null>(null)
const errorMessage = ref<string | null>(null)
const advanced = ref(false)
const version = ref('')
const url = ref('')
const starting = ref(false)
// An update that this dialog started or found running, and whether it has ended since.
const updateRunning = ref(false)
let updateFinished = false
let pollTimer: ReturnType<typeof setTimeout> | null = null
let session = 0

const busy = computed(() => starting.value || (status.value !== null && isInProgress(status.value)))
// The main device restarts at the end of an update; closing before it is back would lose track of it.
const locked = computed(() => !props.target.slave && updateRunning.value && busy.value)
const check = computed(() => checkUpdate({
    advanced: advanced.value, version: version.value, url: url.value,
    status: status.value ?? 'not-available', latestVersion: latestVersion.value
}))
const validation = computed(() => {
    if (!advanced.value || check.value.ok) {
        return null
    }

    return {missing: d.versionOrUrl, both: d.versionAndUrl}[check.value.error ?? 'missing'] ?? null
})
const statusText = computed(() => {
    const value = status.value
    if (value === null) {
        return d.loading
    }

    return d.statuses[value] ?? value
})

function stopPolling(): void {
    session++
    if (pollTimer) {
        clearTimeout(pollTimer)
        pollTimer = null
    }
}

/** Read the device's firmware details; returns whether an update is still going on. */
async function fetchInfo(initial = false): Promise<boolean> {
    const info = await getFirmware(slaveOf(props.target))
    const state = firmwareState(info)
    if (!state.running && updateRunning.value) {
        updateRunning.value = false
        if (state.status !== 'error') {
            updateFinished = true
            toast.add({title: d.updated, color: 'success', duration: 0})
        }
    }

    currentVersion.value = info.version
    latestVersion.value = info.latest_version ?? ''
    releaseDate.value = info.latest_date ?? ''
    status.value = state.status
    if (initial) {
        url.value = info.latest_url ?? ''
    }

    return state.running
}

/** Check again every second until the update ends. Any error means the device is restarting. */
async function poll(mine: number): Promise<void> {
    let running: boolean
    try {
        running = await inBackground(fetchInfo)
    }
    catch {
        status.value = 'restarting'
        running = true
    }
    if (mine !== session || !running) {
        return
    }

    pollTimer = setTimeout(() => poll(mine), POLL_INTERVAL)
}

async function load(): Promise<void> {
    stopPolling()
    const mine = session
    currentVersion.value = latestVersion.value = releaseDate.value = version.value = url.value = ''
    status.value = null
    errorMessage.value = null
    advanced.value = false
    updateRunning.value = false
    updateFinished = false
    try {
        if (await fetchInfo(true)) {
            updateRunning.value = true
            pollTimer = setTimeout(() => poll(mine), POLL_INTERVAL)
        }
    }
    catch (e) {
        status.value = 'error'
        errorMessage.value = e instanceof APIError ? e.pretty : String(e)
    }
}

async function update(): Promise<void> {
    const result = check.value
    if (!result.ok) {
        return
    }

    starting.value = true
    errorMessage.value = null
    try {
        await patchFirmware(result.params, slaveOf(props.target))
        updateRunning.value = true
        await poll(session)
    }
    catch (e) {
        errorMessage.value = e instanceof APIError ? e.pretty : String(e)
    }
    finally {
        starting.value = false
    }
}

watch(open, (isOpen, wasOpen) => {
    if (isOpen) {
        load()
        return
    }

    stopPolling()
    // The main device now runs the new firmware, so this page is out of date.
    if (wasOpen && updateFinished && !props.target.slave) {
        setTimeout(() => window.location.reload(), 1000)
    }
}, {immediate: true})

onUnmounted(stopPolling)
</script>

<template>
    <UModal
        v-model:open="open"
        :title="d.title"
        :dismissible="!locked"
        :close="locked ? false : undefined"
    >
        <template #body>
            <div class="flex flex-col gap-4" data-testid="firmware-dialog">
                <UAlert
                    v-if="errorMessage"
                    :description="errorMessage"
                    color="error"
                    variant="subtle"
                    icon="i-bi-exclamation-triangle"
                    data-testid="firmware-error"
                />
                <dl class="grid grid-cols-[auto_1fr] items-center gap-x-4 gap-y-2 text-sm">
                    <dt class="text-muted">
                        {{ d.currentVersion }}
                    </dt>
                    <dd class="font-mono" data-testid="firmware-current">
                        {{ currentVersion || '-' }}
                    </dd>
                    <dt class="text-muted">
                        {{ d.status }}
                    </dt>
                    <dd class="flex items-center gap-2" data-testid="firmware-status" :data-status="status">
                        <UIcon
                            v-if="status === null || isInProgress(status)"
                            name="i-bi-arrow-repeat"
                            class="size-4 animate-spin text-primary"
                        />
                        <UIcon
                            v-else-if="status === 'uptodate'"
                            name="i-bi-check-circle"
                            class="size-4 text-success"
                        />
                        <UIcon
                            v-else-if="status === 'updatable'"
                            name="i-bi-arrow-up-circle"
                            class="size-4 text-info"
                        />
                        <UIcon
                            v-else-if="status === 'error'"
                            name="i-bi-exclamation-circle"
                            class="size-4 text-error"
                        />
                        <UIcon v-else name="i-bi-question-circle" class="size-4 text-muted" />
                        <span>{{ statusText }}{{ status !== null && isInProgress(status) ? '...' : '' }}</span>
                    </dd>
                    <dt class="text-muted">
                        {{ d.latestVersion }}
                    </dt>
                    <dd class="font-mono" data-testid="firmware-latest">
                        {{ latestVersion || '-' }}
                    </dd>
                    <dt class="text-muted">
                        {{ d.releaseDate }}
                    </dt>
                    <dd data-testid="firmware-date">
                        {{ releaseDate || '-' }}
                    </dd>
                </dl>
                <USeparator />
                <USwitch
                    v-model="advanced"
                    :label="d.advanced"
                    :description="d.advancedDescription"
                    :disabled="busy"
                    data-testid="firmware-advanced"
                />
                <template v-if="advanced">
                    <UFormField :label="d.version" :error="validation ?? undefined">
                        <UInput
                            v-model="version"
                            :disabled="busy"
                            class="w-full"
                            data-testid="firmware-version"
                            @keydown.enter="update"
                        />
                    </UFormField>
                    <UFormField :label="d.url">
                        <UInput
                            v-model="url"
                            :disabled="busy"
                            class="w-full"
                            data-testid="firmware-url"
                            @keydown.enter="update"
                        />
                    </UFormField>
                </template>
            </div>
        </template>
        <template #footer>
            <div class="flex w-full justify-end gap-2">
                <UButton
                    :label="t.close"
                    color="neutral"
                    variant="outline"
                    :disabled="locked"
                    data-testid="firmware-close"
                    @click="open = false"
                />
                <UButton
                    :label="d.update"
                    :loading="busy"
                    :disabled="!check.ok"
                    data-testid="firmware-update"
                    @click="update"
                />
            </div>
        </template>
    </UModal>
</template>
