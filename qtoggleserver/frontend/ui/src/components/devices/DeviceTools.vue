<script setup lang="ts">
import {ref} from 'vue'

import {postReset} from '@/api/endpoints'
import {APIError} from '@/api/errors'
import FormSection from '@/components/FormSection.vue'
import DeviceProgress from '@/components/devices/DeviceProgress.vue'
import BackupModal from '@/components/devices/tools/BackupModal.vue'
import FirmwareModal from '@/components/devices/tools/FirmwareModal.vue'
import RestoreModal from '@/components/devices/tools/RestoreModal.vue'
import {GO_OFFLINE_TIMEOUT} from '@/devices/form'
import {supportsFirmware} from '@/devices/tools/firmware'
import {slaveOf} from '@/devices/tools/target'
import type {ToolsTarget} from '@/devices/tools/target'
import {useDeviceWaiting} from '@/devices/use-device-form'
import {trackOccurrence} from '@/devices/wait'
import {useConnectionStore} from '@/stores/connection'
import {useDataStore} from '@/stores/data'
import {strings} from '@/strings'
import {confirm} from '@/utils/use-confirm'

const props = defineProps<{
    target: ToolsTarget
    /** Where the device's ports are, when there is a link to them. */
    portsPath?: string
}>()
const emit = defineEmits<{
    /** The device was reset to factory defaults and is gone for now. */
    reset: []
    /** A restore renamed the device. */
    renamed: [name: string]
}>()

const t = strings.devices.tools

const connection = useConnectionStore()
const data = useDataStore()
const toast = useToast()

const busy = ref(false)
const firmwareOpen = ref(false)
const backupOpen = ref(false)
const restoreOpen = ref(false)
const {progress, errorMessage, waitFor, waitReconnect, stop: stopWaiting} = useDeviceWaiting()

/** The main device is the one this browser talks to, so its own connection tells whether it is up. */
const isOnline = (name: string): boolean => props.target.slave
    ? data.slaves[name]?.online === true
    : connection.status === 'connected'

// A slave the master cannot reach cannot be asked, except about its firmware, as in the old UI.
const unavailable = (): boolean => !connection.canWrite || (props.target.slave && !isOnline(props.target.name))

function message(error: unknown): string {
    return error instanceof APIError ? error.pretty : String(error)
}

async function reboot(name: string): Promise<void> {
    busy.value = true
    errorMessage.value = null
    const offline = trackOccurrence(() => !isOnline(name))
    try {
        await postReset(false, slaveOf({name, slave: props.target.slave}))
        // Not after a stopped wait, or after leaving the page, which stops it too.
        if (await waitReconnect(offline, () => isOnline(name)) === 'done') {
            toast.add({title: t.rebooted, color: 'success'})
        }
    }
    catch (e) {
        errorMessage.value = message(e)
    }
    finally {
        offline.stop()
        busy.value = false
    }
}

async function confirmReboot(): Promise<void> {
    const asked = await confirm({
        title: t.rebootTitle, name: props.target.displayName, description: t.rebootText, action: t.rebootAction
    })
    if (asked) {
        await reboot(props.target.name)
    }
}

async function confirmFactoryReset(): Promise<void> {
    const asked = await confirm({
        title: t.factoryResetTitle, name: props.target.displayName, description: t.factoryResetText,
        action: t.factoryResetAction, danger: true, typeName: props.target.displayName
    })
    if (!asked) {
        return
    }

    busy.value = true
    errorMessage.value = null
    const offline = trackOccurrence(() => !isOnline(props.target.name))
    try {
        await postReset(true, slaveOf(props.target))
        const result = await waitFor(t.waitingDisconnect, () => offline.seen.value, GO_OFFLINE_TIMEOUT)
        if (result === 'timeout') {
            errorMessage.value = t.disconnectTimeout
        }
        else if (result === 'done') {
            toast.add({title: t.wasReset, color: 'success'})
            emit('reset')
        }
    }
    catch (e) {
        errorMessage.value = message(e)
    }
    finally {
        offline.stop()
        busy.value = false
    }
}

async function onRestored(name: string, rebootAfter: boolean): Promise<void> {
    if (name !== props.target.name) {
        emit('renamed', name)
    }
    if (rebootAfter) {
        await reboot(name)
    }
}
</script>

<template>
    <FormSection :title="t.title" :description="t.description" data-testid="device-tools">
        <DeviceProgress v-if="progress" :text="progress" @stop="stopWaiting" />
        <UAlert
            v-if="errorMessage"
            :description="errorMessage"
            color="error"
            variant="subtle"
            icon="i-bi-exclamation-triangle"
            data-testid="tools-error"
        />
        <div class="grid grid-cols-2 gap-2 sm:grid-cols-3" data-testid="tools-buttons">
            <UButton
                v-if="portsPath"
                :to="portsPath"
                :label="t.ports"
                icon="i-bi-plug"
                color="neutral"
                variant="outline"
                block
                data-testid="device-ports"
            />
            <UButton
                :label="t.reboot"
                icon="i-bi-arrow-clockwise"
                color="neutral"
                variant="outline"
                block
                :disabled="busy || unavailable()"
                data-testid="tool-reboot"
                @click="confirmReboot"
            />
            <UButton
                v-if="supportsFirmware(target.flags)"
                :label="t.firmware"
                icon="i-bi-cpu"
                color="neutral"
                variant="outline"
                block
                :disabled="busy || !connection.canWrite"
                data-testid="tool-firmware"
                @click="firmwareOpen = true"
            />
            <UButton
                :label="t.backup"
                icon="i-bi-download"
                color="neutral"
                variant="outline"
                block
                :disabled="busy || unavailable()"
                data-testid="tool-backup"
                @click="backupOpen = true"
            />
            <UButton
                :label="t.restore"
                icon="i-bi-upload"
                color="neutral"
                variant="outline"
                block
                :disabled="busy || unavailable()"
                data-testid="tool-restore"
                @click="restoreOpen = true"
            />
            <UButton
                :label="t.factoryReset"
                icon="i-bi-exclamation-triangle"
                color="error"
                variant="soft"
                block
                :disabled="busy || unavailable()"
                data-testid="tool-factory-reset"
                @click="confirmFactoryReset"
            />
        </div>
        <FirmwareModal v-model:open="firmwareOpen" :target="target" />
        <BackupModal v-model:open="backupOpen" :target="target" />
        <RestoreModal v-model:open="restoreOpen" :target="target" @restored="onRestored" />
    </FormSection>
</template>
