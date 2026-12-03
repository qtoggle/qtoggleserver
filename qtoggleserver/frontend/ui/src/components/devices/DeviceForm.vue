<script setup lang="ts">
import {useIntervalFn} from '@vueuse/core'
import {computed, ref, watch} from 'vue'
import {useRouter} from 'vue-router'

import {DEFAULT_TIMEOUT} from '@/api/client'
import {deleteSlaveDevice, getSlaveDevices, patchSlaveDevice, patchSlaveDeviceAttrs} from '@/api/endpoints'
import type {SlaveDevice} from '@/api/types'
import {orderedAttrdefs} from '@/attrdefs/build'
import {NO_EVENT_DEVICE_ATTRS} from '@/attrdefs/device'
import {invalidFieldError} from '@/attrdefs/expressions'
import {loadConfigsFor} from '@/attrdefs/provisioning'
import AttrdefForm from '@/components/attrdefs/AttrdefForm.vue'
import FormActionBar from '@/components/FormActionBar.vue'
import FormSection from '@/components/FormSection.vue'
import DeviceProgress from '@/components/devices/DeviceProgress.vue'
import DeviceStats from '@/components/devices/DeviceStats.vue'
import DeviceTools from '@/components/devices/DeviceTools.vue'
import LeaveModal from '@/components/LeaveModal.vue'
import {
    COME_ONLINE_TIMEOUT, confirmQuestion, deviceFormAttrdefs, deviceFormAttrs, isJustEnabled, PATCHABLE_MASTER_FIELDS,
    splitChanges, willReconnect
} from '@/devices/form'
import {isStatAttr} from '@/devices/stats'
import {slaveTarget} from '@/devices/tools/target'
import {useDeviceWaiting} from '@/devices/use-device-form'
import {trackOccurrence} from '@/devices/wait'
import {useConnectionStore} from '@/stores/connection'
import {useDataStore} from '@/stores/data'
import {strings} from '@/strings'
import {expectEvent} from '@/sync/expected'
import {confirm} from '@/utils/use-confirm'
import {useErrorToast} from '@/utils/use-error-toast'
import {useLeaveGuard} from '@/utils/use-leave-guard'

const props = defineProps<{slave: SlaveDevice}>()
const emit = defineEmits<{leaving: [leaving: boolean]}>()

const f = strings.devices.form

/** Refresh the last seen time this often, in milliseconds, as the old UI did. */
const LAST_SEEN_REFRESH = 10 * 1000
const TICK = 1000

const data = useDataStore()
const connection = useConnectionStore()
const router = useRouter()
const toast = useToast()
const showError = useErrorToast()

const form = ref<InstanceType<typeof AttrdefForm> | null>(null)
const busy = ref(false)
const leaving = ref(false)
const {progress, errorMessage, waitFor, waitReconnect, stop: stopWaiting} = useDeviceWaiting()

const canApply = computed(() => !!form.value?.dirty && connection.canWrite && !progress.value)
const name = computed(() => props.slave.name)
const attrdefs = computed(() => deviceFormAttrdefs(props.slave))
const defs = computed(() => orderedAttrdefs(attrdefs.value).filter(entry => !isStatAttr(entry.name)))
const provisioning = computed(() => props.slave.provisioning ?? [])
const target = computed(() => slaveTarget(props.slave))
const portsPath = computed(() => `/ports/${encodeURIComponent(name.value)}`)

const lastSeen = ref<unknown>(props.slave.last_seen)
watch(() => props.slave.last_seen, (value) => {
    lastSeen.value = value
})
watch(() => props.slave.attrs?.vendor, loadConfigsFor, {immediate: true})
const attrs = computed(() => deviceFormAttrs(props.slave, lastSeen.value))
// The status tiles follow the same refresh as the last seen time.
const liveAttrs = ref<Record<string, unknown> | undefined>(props.slave.attrs)
watch(() => props.slave.attrs, (value) => {
    liveAttrs.value = value
})
const stats = computed(() => props.slave.enabled ? liveAttrs.value ?? {} : {})
// The shown "time ago" is worked out again on every tick.
const clock = ref(0)

useIntervalFn(() => {
    clock.value++
}, TICK)

let refreshing = false
useIntervalFn(async () => {
    // A slow master must not pile up requests, and a removed device has nothing left to read.
    if (refreshing || leaving.value) {
        return
    }
    refreshing = true
    try {
        const slave = (await getSlaveDevices()).find(s => s.name === name.value)
        if (slave) {
            lastSeen.value = slave.last_seen
            liveAttrs.value = slave.attrs
        }
    }
    catch {
        // Keep showing the last known time; the next refresh tries again.
    }
    finally {
        refreshing = false
    }
}, LAST_SEEN_REFRESH)

const isOnline = (deviceName: string): boolean => data.slaves[deviceName]?.online === true

/** A renamed device is removed and added again under its new name; follow it there. */
async function followRename(newName: string): Promise<void> {
    const result = await waitFor(f.waitingOnline, () => isOnline(newName), COME_ONLINE_TIMEOUT)
    if (result === 'timeout') {
        errorMessage.value = f.offlineTimeout
    }
    if (data.slaves[newName]) {
        await router.replace(`/devices/${encodeURIComponent(newName)}`)
    }
}

async function applyMaster(master: Record<string, unknown>, changed: string[]): Promise<void> {
    const justEnabled = isJustEnabled(master, props.slave)
    const expected = expectEvent('slave-device-update', {name: name.value})
    try {
        await patchSlaveDevice(name.value, master)
    }
    catch (e) {
        expected.cancel()
        throw e
    }
    form.value?.markApplied(changed)
    if (justEnabled && await waitFor(f.waitingOnline, () => isOnline(name.value), DEFAULT_TIMEOUT) === 'timeout') {
        errorMessage.value = f.offlineTimeout
    }
}

/** Returns false when a field was refused and shows why in the field. */
async function applyAttrs(newAttrs: Record<string, unknown>): Promise<boolean> {
    const current = form.value!
    const renamed = typeof newAttrs.name === 'string' ? newAttrs.name : null
    const reconnect = willReconnect(newAttrs, attrdefs.value)
    const offline = trackOccurrence(() => !isOnline(name.value))
    leaving.value = leaving.value || !!renamed
    emit('leaving', leaving.value)
    // A renamed slave is removed and added again, so no update event comes.
    const expected = renamed ? null : expectEvent('slave-device-update', {name: name.value})
    try {
        await patchSlaveDeviceAttrs(name.value, newAttrs)
    }
    catch (e) {
        expected?.cancel()
        offline.stop()
        leaving.value = false
        emit('leaving', false)
        const invalid = invalidFieldError(e)
        if (invalid && current.setError(invalid.field, invalid.message)) {
            return false
        }
        throw e
    }
    current.markApplied(Object.keys(newAttrs))
    if (renamed) {
        offline.stop()
        await followRename(renamed)
    }
    else if (reconnect) {
        await waitReconnect(offline, () => isOnline(name.value))
    }
    else {
        offline.stop()
    }

    return true
}

async function apply(): Promise<void> {
    const current = form.value
    if (!current || busy.value || !current.validate()) {
        return
    }

    const changes = current.changes()
    const {master, attrs: newAttrs} = splitChanges(changes, props.slave)
    const question = confirmQuestion(newAttrs, attrdefs.value)
    if (question && !await confirmChange(question)) {
        return
    }

    busy.value = true
    errorMessage.value = null
    try {
        if (master) {
            await applyMaster(master, Object.keys(changes).filter(field => PATCHABLE_MASTER_FIELDS.includes(field)))
        }
        if (Object.keys(newAttrs).length && !await applyAttrs(newAttrs)) {
            return
        }
        if (!errorMessage.value) {
            toast.add({title: f.updated, color: 'success'})
        }
    }
    catch (e) {
        showError(e)
    }
    finally {
        busy.value = false
        leaving.value = false
        emit('leaving', false)
    }
}

function confirmChange(question: string): Promise<boolean> {
    return confirm({title: f.confirmTitle, description: question, action: f.confirmApply})
}

async function confirmRemove(): Promise<void> {
    const name = props.slave.attrs?.display_name || props.slave.name
    if (await confirm({title: f.removeTitle, name, description: f.removeText, action: f.removeAction, danger: true})) {
        await remove()
    }
}

async function remove(): Promise<void> {
    // The server's `slave-device-remove` event may come before the answer; the page must not treat that as an error.
    leaving.value = true
    emit('leaving', true)
    const expected = expectEvent('slave-device-remove', {name: name.value})
    try {
        await deleteSlaveDevice(name.value)
        await router.replace('/devices')
    }
    catch (e) {
        expected.cancel()
        leaving.value = false
        emit('leaving', false)
        showError(e)
    }
}

const leaveGuard = useLeaveGuard(() => !!form.value?.dirty && !leaving.value)
</script>

<template>
    <div class="flex flex-col" data-testid="device-form">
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
                :provisioning="provisioning"
                :no-updated="NO_EVENT_DEVICE_ATTRS"
                :clock="clock"
                @submit="canApply && apply()"
            >
                <template #before>
                    <DeviceStats :attrs="stats" />
                </template>
            </AttrdefForm>
        </div>
        <DeviceTools
            :target="target"
            :ports-path="portsPath"
            @reset="router.replace('/devices')"
            @renamed="followRename"
        />
        <FormSection :title="strings.form.dangerTitle" :description="f.dangerDescription" danger>
            <div>
                <UButton
                    :label="f.remove"
                    icon="i-bi-trash"
                    color="error"
                    variant="subtle"
                    data-testid="device-remove"
                    @click="confirmRemove"
                />
            </div>
        </FormSection>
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
