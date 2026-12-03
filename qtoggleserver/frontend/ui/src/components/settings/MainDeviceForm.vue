<script setup lang="ts">
import {useIntervalFn} from '@vueuse/core'
import {computed, ref, watch} from 'vue'

import {updateAdminPassword} from '@/api/credentials'
import {getDevice, patchDevice} from '@/api/endpoints'
import type {DeviceAttrs} from '@/api/types'
import {orderedAttrdefs} from '@/attrdefs/build'
import {deviceAttrdefs, NO_EVENT_DEVICE_ATTRS, preprocessDeviceAttrs} from '@/attrdefs/device'
import {invalidFieldError} from '@/attrdefs/expressions'
import {loadConfigsFor} from '@/attrdefs/provisioning'
import AttrdefForm from '@/components/attrdefs/AttrdefForm.vue'
import FormActionBar from '@/components/FormActionBar.vue'
import DeviceProgress from '@/components/devices/DeviceProgress.vue'
import DeviceStats from '@/components/devices/DeviceStats.vue'
import DeviceTools from '@/components/devices/DeviceTools.vue'
import LeaveModal from '@/components/LeaveModal.vue'
import {confirmQuestion, willReconnect} from '@/devices/form'
import {isStatAttr} from '@/devices/stats'
import {useDeviceWaiting} from '@/devices/use-device-form'
import {mainTarget} from '@/devices/tools/target'
import {trackOccurrence} from '@/devices/wait'
import {useConnectionStore} from '@/stores/connection'
import {strings} from '@/strings'
import {expectEvent} from '@/sync/expected'
import {confirm} from '@/utils/use-confirm'
import {useErrorToast} from '@/utils/use-error-toast'
import {useLeaveGuard} from '@/utils/use-leave-guard'

const props = defineProps<{device: DeviceAttrs}>()

const f = strings.devices.form

const connection = useConnectionStore()
const toast = useToast()
const showError = useErrorToast()

const form = ref<InstanceType<typeof AttrdefForm> | null>(null)
const busy = ref(false)
const {progress, errorMessage, waitReconnect, stop: stopWaiting} = useDeviceWaiting()

const canApply = computed(() => !!form.value?.dirty && connection.canWrite && !progress.value)
const attrdefs = computed(() => deviceAttrdefs(props.device))
const defs = computed(() => orderedAttrdefs(attrdefs.value).filter(entry => !isStatAttr(entry.name)))
const attrs = computed(() => preprocessDeviceAttrs(props.device))
const target = computed(() => mainTarget(props.device))
const portsPath = computed(() => `/ports/${encodeURIComponent(props.device.name)}`)

watch(() => props.device.vendor, loadConfigsFor, {immediate: true})

/** Refresh the status tiles this often, in milliseconds, as these values may come without events. */
const STATS_REFRESH = 10 * 1000
const liveAttrs = ref<Record<string, unknown>>(props.device)
watch(() => props.device, (value) => {
    liveAttrs.value = value
})

let refreshing = false
useIntervalFn(async () => {
    if (refreshing) {
        return
    }
    refreshing = true
    try {
        liveAttrs.value = await getDevice()
    }
    catch {
        // Keep showing the last known values; the next refresh tries again.
    }
    finally {
        refreshing = false
    }
}, STATS_REFRESH)

async function apply(): Promise<void> {
    const current = form.value
    if (!current || busy.value || !current.validate()) {
        return
    }

    const changes = current.changes()
    const question = confirmQuestion(changes, attrdefs.value)
    if (question && !await confirm({title: f.confirmTitle, description: question, action: f.confirmApply})) {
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
    <!-- No box of its own, so the action bar can stick across the whole page. -->
    <div class="contents" data-testid="main-device-form">
        <DeviceProgress
            v-if="progress"
            :text="progress"
            class="mb-6"
            @stop="stopWaiting"
        />
        <UAlert
            v-if="errorMessage"
            :description="errorMessage"
            color="error"
            variant="subtle"
            icon="i-bi-exclamation-triangle"
            class="mb-6"
            data-testid="device-error"
        />
        <div :class="{'pointer-events-none opacity-60': progress}" :inert="!!progress">
            <AttrdefForm
                ref="form"
                :defs="defs"
                :attrs="attrs"
                :no-updated="NO_EVENT_DEVICE_ATTRS"
                @submit="canApply && apply()"
            >
                <template #before>
                    <DeviceStats :attrs="liveAttrs" />
                </template>
            </AttrdefForm>
        </div>
        <DeviceTools :target="target" :ports-path="portsPath" />
        <slot />
        <FormActionBar
            :visible="!!form?.dirty"
            :can-apply="canApply"
            :busy="busy && !progress"
            test-prefix="device"
            @discard="form?.reset()"
            @apply="apply"
        />
        <LeaveModal :open="leaveGuard.pending()" @answer="leaveGuard.respond" />
    </div>
</template>
