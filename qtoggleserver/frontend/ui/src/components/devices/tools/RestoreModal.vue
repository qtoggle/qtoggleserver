<script setup lang="ts">
import {computed, ref, watch} from 'vue'

import {writeBackupData} from '@/api/endpoints'
import {APIError} from '@/api/errors'
import DeviceProgress from '@/components/devices/DeviceProgress.vue'
import EndpointList from '@/components/devices/tools/EndpointList.vue'
import {COME_ONLINE_TIMEOUT} from '@/devices/form'
import {
    endpointName, parseBackupFile, prepareRestoreData, renamedTo, restoreErrorHint
} from '@/devices/tools/backup'
import type {BackupFile} from '@/devices/tools/backup'
import {runSteps} from '@/devices/tools/run'
import type {StepState} from '@/devices/tools/run'
import {slaveOf} from '@/devices/tools/target'
import type {ToolsTarget} from '@/devices/tools/target'
import {useBackupEndpoints} from '@/devices/tools/use-endpoints'
import {useDeviceWaiting} from '@/devices/use-device-form'
import {useDataStore} from '@/stores/data'
import {strings} from '@/strings'
import {useDialogHistory} from '@/utils/dialog-history'

const props = defineProps<{target: ToolsTarget}>()
const emit = defineEmits<{restored: [name: string, reboot: boolean]}>()
const open = defineModel<boolean>('open', {required: true})
useDialogHistory(() => open.value, () => {
    open.value = false
})

const t = strings.devices.tools
const d = t.restoreDialog

const data = useDataStore()
const toast = useToast()
const {endpoints, failed, load} = useBackupEndpoints()
const {progress, stop: stopWaiting, waitFor} = useDeviceWaiting()
const selected = ref<Record<string, boolean>>({})
const states = ref<Record<string, StepState>>({})
const running = ref(false)
const file = ref<BackupFile | null>(null)
const fileError = ref(false)
const rebootAfter = ref(true)
const fileText = ref<string | null>(null)
let cancelled = false

const shown = computed(() => endpoints.value.filter(e => file.value?.supplied.includes(endpointName(e.path))))
const chosen = computed(() => shown.value.filter(e => selected.value[endpointName(e.path)]))

watch(open, async (isOpen) => {
    if (!isOpen) {
        cancelled = true
        stopWaiting()
        return
    }
    cancelled = false
    states.value = {}
    fileText.value = null
    rebootAfter.value = true
    await load(props.target)
}, {immediate: true})

async function onFile(event: Event): Promise<void> {
    const picked = (event.target as HTMLInputElement).files?.[0]
    states.value = {}
    fileText.value = picked ? await picked.text() : null
}

// The file may be picked before the device's endpoints have loaded.
watch([fileText, endpoints], () => {
    file.value = fileText.value === null ? null : parseBackupFile(fileText.value, endpoints.value)
    fileError.value = fileText.value !== null && !file.value && !!endpoints.value.length
    selected.value = Object.fromEntries((file.value?.supplied ?? []).map(name => [name, true]))
})

async function restore(): Promise<void> {
    const backup = file.value
    if (!backup) {
        return
    }

    running.value = true
    cancelled = false
    states.value = {}
    // Restoring a slave's own name makes the master add it again under the new name.
    let name = props.target.name
    const byName = new Map(chosen.value.map(e => [endpointName(e.path), e]))
    const ok = await runSteps([...byName.keys()], async (step) => {
        const endpoint = byName.get(step)!
        const body = prepareRestoreData(endpoint, backup.content)
        try {
            const slave = slaveOf({name, slave: props.target.slave})
            await writeBackupData(endpoint.restoreMethod, endpoint.path, body, slave)
        }
        catch (e) {
            if (e instanceof APIError) {
                const hint = restoreErrorHint(body, e.params)
                throw new Error(hint ? `${e.pretty} ${hint}` : e.pretty)
            }
            throw e
        }

        const renamed = renamedTo(endpoint, body)
        if (props.target.slave && renamed && renamed !== name) {
            name = renamed
            const result = await waitFor(
                strings.devices.form.waitingOnline, () => data.slaves[renamed]?.online === true, COME_ONLINE_TIMEOUT
            )
            if (result !== 'done') {
                throw new Error(strings.devices.form.offlineTimeout)
            }
        }
    }, {
        onState: (step, state) => {
            states.value[step] = state
        },
        isCancelled: () => cancelled,
        skippedMessage: d.skipped
    })
    running.value = false
    if (ok) {
        toast.add({title: d.restored, color: 'success'})
        open.value = false
        emit('restored', name, rebootAfter.value)
    }
}
</script>

<template>
    <UModal v-model:open="open" :title="d.title" :description="d.description">
        <template #body>
            <div class="flex flex-col gap-4" data-testid="restore-dialog">
                <UAlert
                    v-if="failed"
                    :description="strings.devices.tools.backupDialog.loadFailed"
                    color="error"
                    variant="subtle"
                    icon="i-bi-exclamation-triangle"
                />
                <DeviceProgress v-if="progress" :text="progress" @stop="stopWaiting" />
                <UFormField :label="d.file" :error="fileError ? d.invalidFile : undefined">
                    <input
                        type="file"
                        accept="application/json,.json"
                        :disabled="running || failed"
                        class="block w-full text-sm text-muted file:mr-3 file:cursor-pointer file:rounded-md
                            file:border-0 file:bg-elevated file:px-3 file:py-1.5 file:text-sm file:font-medium
                            file:text-default hover:file:bg-accented"
                        data-testid="restore-file"
                        @change="onFile"
                    >
                </UFormField>
                <template v-if="file">
                    <EndpointList
                        v-model="selected"
                        :endpoints="shown"
                        :states="states"
                        :disabled="running"
                    />
                    <USeparator />
                    <USwitch
                        v-model="rebootAfter"
                        :label="d.rebootAfter"
                        :description="d.rebootAfterDescription"
                        :disabled="running"
                        data-testid="restore-reboot"
                    />
                </template>
            </div>
        </template>
        <template #footer>
            <div class="flex w-full justify-end gap-2">
                <UButton
                    :label="t.close"
                    color="neutral"
                    variant="outline"
                    data-testid="restore-close"
                    @click="open = false"
                />
                <UButton
                    :label="d.restore"
                    :loading="running"
                    :disabled="!file || !chosen.length"
                    data-testid="restore-start"
                    @click="restore"
                />
            </div>
        </template>
    </UModal>
</template>
