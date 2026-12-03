<script setup lang="ts">
import {computed, ref, watch} from 'vue'

import {updateAdminPassword} from '@/api/credentials'
import {patchDevice} from '@/api/endpoints'
import type {DeviceAttrs} from '@/api/types'
import {orderedAttrdefs} from '@/attrdefs/build'
import {deviceAttrdefs, NO_EVENT_DEVICE_ATTRS, preprocessDeviceAttrs} from '@/attrdefs/device'
import {invalidFieldError} from '@/attrdefs/expressions'
import {loadConfigsFor} from '@/attrdefs/provisioning'
import AttrdefForm from '@/components/attrdefs/AttrdefForm.vue'
import ConfirmModal from '@/components/devices/ConfirmModal.vue'
import DeviceProgress from '@/components/devices/DeviceProgress.vue'
import DeviceTools from '@/components/devices/DeviceTools.vue'
import LeaveModal from '@/components/LeaveModal.vue'
import {confirmQuestion, willReconnect} from '@/devices/form'
import {useConfirmation, useDeviceWaiting} from '@/devices/use-device-form'
import {mainTarget} from '@/devices/tools/target'
import {trackOccurrence} from '@/devices/wait'
import {useConnectionStore} from '@/stores/connection'
import {strings} from '@/strings'
import {expectEvent} from '@/sync/expected'
import {useErrorToast} from '@/utils/use-error-toast'
import {useLeaveGuard} from '@/utils/use-leave-guard'

const props = defineProps<{device: DeviceAttrs}>()

const f = strings.devices.form

const connection = useConnectionStore()
const toast = useToast()
const showError = useErrorToast()

const form = ref<InstanceType<typeof AttrdefForm> | null>(null)
const busy = ref(false)
const {pending: confirmation, confirm, answer: answerConfirmation} = useConfirmation()
const {progress, errorMessage, waitReconnect, stop: stopWaiting} = useDeviceWaiting()

const canApply = computed(() => !!form.value?.dirty && connection.canWrite && !progress.value)
const attrdefs = computed(() => deviceAttrdefs(props.device))
const defs = computed(() => orderedAttrdefs(attrdefs.value))
const attrs = computed(() => preprocessDeviceAttrs(props.device))
const target = computed(() => mainTarget(props.device))
const portsPath = computed(() => `/ports/${encodeURIComponent(props.device.name)}`)

watch(() => props.device.vendor, loadConfigsFor, {immediate: true})

async function apply(): Promise<void> {
    const current = form.value
    if (!current || busy.value || !current.validate()) {
        return
    }

    const changes = current.changes()
    const question = confirmQuestion(changes, attrdefs.value)
    if (question && !await confirm(question)) {
        return
    }

    busy.value = true
    errorMessage.value = null
    // A change such as the Wi-Fi network cuts this browser's own connection, which then comes back.
    const offline = trackOccurrence(() => connection.status === 'disconnected')
    const expected = expectEvent('device-update')
    try {
        await patchDevice(changes)
        current.markApplied(Object.keys(changes))
        if (typeof changes.admin_password === 'string') {
            updateAdminPassword(changes.admin_password)
        }
        if (willReconnect(changes, attrdefs.value)) {
            await waitReconnect(offline, () => connection.status === 'connected')
        }
        if (!errorMessage.value) {
            toast.add({title: f.updated, color: 'success'})
        }
    }
    catch (e) {
        const invalid = invalidFieldError(e)
        if (!invalid || !current.setError(invalid.field, invalid.message)) {
            showError(e)
        }
    }
    finally {
        offline.stop()
        expected.cancel()
        busy.value = false
    }
}

const leaveGuard = useLeaveGuard(() => !!form.value?.dirty)
</script>

<template>
    <div class="flex flex-col gap-5" data-testid="main-device-form">
        <DeviceProgress v-if="progress" :text="progress" @stop="stopWaiting" />
        <UAlert
            v-if="errorMessage"
            :description="errorMessage"
            color="error"
            variant="subtle"
            icon="i-lucide-triangle-alert"
            data-testid="device-error"
        />
        <div :class="{'pointer-events-none opacity-60': progress}" :inert="!!progress">
            <AttrdefForm
                ref="form"
                :defs="defs"
                :attrs="attrs"
                :no-updated="NO_EVENT_DEVICE_ATTRS"
                @submit="canApply && apply()"
            />
        </div>
        <USeparator />
        <div class="flex justify-end">
            <UButton
                :label="f.apply"
                :disabled="!canApply"
                :loading="busy && !progress"
                data-testid="device-apply"
                @click="apply"
            />
        </div>
        <USeparator />
        <DeviceTools :target="target" :ports-path="portsPath" />
        <ConfirmModal :question="confirmation?.question ?? null" @answer="answerConfirmation" />
        <LeaveModal :open="leaveGuard.pending()" @answer="leaveGuard.respond" />
    </div>
</template>
