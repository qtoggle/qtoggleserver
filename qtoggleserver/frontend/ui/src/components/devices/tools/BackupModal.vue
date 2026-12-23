<script setup lang="ts">
import {computed, ref, watch} from 'vue'

import {readBackupData} from '@/api/endpoints'
import EndpointList from '@/components/devices/tools/EndpointList.vue'
import {
    backupFileName, buildBackupFile, endpointName, prepareBackupData
} from '@/devices/tools/backup'
import {runSteps} from '@/devices/tools/run'
import type {StepState} from '@/devices/tools/run'
import {slaveOf} from '@/devices/tools/target'
import type {ToolsTarget} from '@/devices/tools/target'
import {useBackupEndpoints} from '@/devices/tools/use-endpoints'
import {strings} from '@/strings'
import {downloadFile} from '@/utils/download'
import {useDialogHistory} from '@/utils/dialog-history'

const props = defineProps<{target: ToolsTarget}>()
const open = defineModel<boolean>('open', {required: true})
useDialogHistory(() => open.value, () => {
    open.value = false
})

const t = strings.devices.tools
const d = t.backupDialog

const {endpoints, failed, load} = useBackupEndpoints()
const selected = ref<Record<string, boolean>>({})
const states = ref<Record<string, StepState>>({})
const running = ref(false)
let cancelled = false

const chosen = computed(() => endpoints.value.filter(e => selected.value[endpointName(e.path)]))

watch(open, async (isOpen) => {
    if (!isOpen) {
        cancelled = true
        return
    }
    cancelled = false
    states.value = {}
    await load(props.target)
    selected.value = Object.fromEntries(endpoints.value.map(e => [endpointName(e.path), true]))
}, {immediate: true})

async function create(): Promise<void> {
    running.value = true
    cancelled = false
    states.value = {}
    const data: Record<string, unknown> = {}
    const byName = new Map(chosen.value.map(e => [endpointName(e.path), e]))
    const ok = await runSteps([...byName.keys()], async (name) => {
        const endpoint = byName.get(name)!
        const {backupMethod, path, backupQuery} = endpoint
        const result = await readBackupData(backupMethod, path, backupQuery, slaveOf(props.target))
        data[name] = prepareBackupData(endpoint, result)
    }, {
        onState: (name, state) => {
            states.value[name] = state
        },
        isCancelled: () => cancelled,
        skippedMessage: d.skipped
    })
    running.value = false
    if (ok) {
        downloadFile(backupFileName(props.target.name, new Date()), 'application/json', buildBackupFile(data))
    }
}
</script>

<template>
    <UModal v-model:open="open" :title="d.title" :description="d.description">
        <template #body>
            <div class="flex flex-col gap-4" data-testid="backup-dialog">
                <UAlert
                    v-if="failed"
                    :description="d.loadFailed"
                    color="error"
                    variant="subtle"
                    icon="i-bi-exclamation-triangle"
                    data-testid="backup-error"
                />
                <EndpointList
                    v-model="selected"
                    :endpoints="endpoints"
                    :states="states"
                    :disabled="running"
                />
            </div>
        </template>
        <template #footer>
            <div class="flex w-full justify-end gap-2">
                <UButton
                    :label="t.close"
                    color="neutral"
                    variant="outline"
                    data-testid="backup-close"
                    @click="open = false"
                />
                <UButton
                    :label="d.create"
                    :loading="running"
                    :disabled="!chosen.length || failed"
                    data-testid="backup-create"
                    @click="create"
                />
            </div>
        </template>
    </UModal>
</template>
