<script setup lang="ts">
import {useIntervalFn} from '@vueuse/core'
import {computed, onUnmounted, ref, watch} from 'vue'
import {useRouter} from 'vue-router'

import {DEFAULT_TIMEOUT} from '@/api/client'
import {deleteSlaveDevice, getSlaveDevices, patchSlaveDevice, patchSlaveDeviceAttrs} from '@/api/endpoints'
import {APIError} from '@/api/errors'
import type {SlaveDevice} from '@/api/types'
import {orderedAttrdefs} from '@/attrdefs/build'
import {NO_EVENT_DEVICE_ATTRS} from '@/attrdefs/device'
import {invalidFieldError} from '@/attrdefs/expressions'
import AttrdefForm from '@/components/attrdefs/AttrdefForm.vue'
import ConfirmButton from '@/components/ConfirmButton.vue'
import LeaveModal from '@/components/LeaveModal.vue'
import {
    COME_ONLINE_TIMEOUT, confirmQuestion, deviceFormAttrdefs, deviceFormAttrs, GO_OFFLINE_TIMEOUT, isJustEnabled,
    PATCHABLE_MASTER_FIELDS, splitChanges, willReconnect
} from '@/devices/form'
import {trackOccurrence, waitUntil, WaitCancelledError, WaitTimeoutError} from '@/devices/wait'
import type {Waiting} from '@/devices/wait'
import {useConnectionStore} from '@/stores/connection'
import {useDataStore} from '@/stores/data'
import {strings} from '@/strings'
import {expectEvent} from '@/sync/expected'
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

const form = ref<InstanceType<typeof AttrdefForm> | null>(null)
const busy = ref(false)
const leaving = ref(false)
const progress = ref<string | null>(null)
const errorMessage = ref<string | null>(null)
let waiting: Waiting | null = null

const name = computed(() => props.slave.name)
const attrdefs = computed(() => deviceFormAttrdefs(props.slave))
const defs = computed(() => orderedAttrdefs(attrdefs.value))
const provisioning = computed(() => props.slave.provisioning ?? [])
const portsPath = computed(() => `/ports/${encodeURIComponent(name.value)}`)

const lastSeen = ref<unknown>(props.slave.last_seen)
watch(() => props.slave.last_seen, (value) => {
    lastSeen.value = value
})
const attrs = computed(() => deviceFormAttrs(props.slave, lastSeen.value))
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
        }
    }
    catch {
        // Keep showing the last known time; the next refresh tries again.
    }
    finally {
        refreshing = false
    }
}, LAST_SEEN_REFRESH)

function showError(error: unknown): void {
    toast.add({title: error instanceof APIError ? error.pretty : String(error), color: 'error'})
}

const confirmation = ref<{question: string, answer: (yes: boolean) => void} | null>(null)

function confirm(question: string): Promise<boolean> {
    return new Promise((resolve) => {
        confirmation.value = {question, answer: resolve}
    })
}

function answerConfirmation(yes: boolean): void {
    confirmation.value?.answer(yes)
    confirmation.value = null
}

type WaitResult = 'done' | 'timeout' | 'stopped'

/** Wait for a condition, showing `text` meanwhile. The user can stop waiting. */
async function waitFor(text: string, condition: () => boolean, seconds: number): Promise<WaitResult> {
    progress.value = text
    waiting = waitUntil(condition, seconds * 1000)
    try {
        await waiting.promise
        return 'done'
    }
    catch (e) {
        if (e instanceof WaitTimeoutError) {
            return 'timeout'
        }
        if (e instanceof WaitCancelledError) {
            return 'stopped'
        }
        throw e
    }
    finally {
        waiting = null
        progress.value = null
    }
}

const isOnline = (deviceName: string): boolean => data.slaves[deviceName]?.online === true

/** Attributes such as the Wi-Fi network make the device go offline, and then come back. */
async function waitReconnect(offline: ReturnType<typeof trackOccurrence>): Promise<void> {
    try {
        let result = await waitFor(f.waitingReconnect, () => offline.seen.value, GO_OFFLINE_TIMEOUT)
        if (result === 'done') {
            result = await waitFor(f.waitingReconnect, () => isOnline(name.value), COME_ONLINE_TIMEOUT)
        }
        if (result === 'timeout') {
            errorMessage.value = f.reconnectTimeout
        }
    }
    finally {
        offline.stop()
    }
}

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
    try {
        await patchSlaveDeviceAttrs(name.value, newAttrs)
    }
    catch (e) {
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
        await waitReconnect(offline)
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
    if (question && !await confirm(question)) {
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

onUnmounted(() => waiting?.cancel())
</script>

<template>
    <div class="flex flex-col gap-5" data-testid="device-form">
        <div
            v-if="progress"
            class="flex items-center gap-3 rounded-md border border-default bg-elevated p-3 text-sm"
            role="status"
            data-testid="device-progress"
        >
            <UIcon name="i-lucide-loader-circle" class="size-5 shrink-0 animate-spin text-primary" />
            <span class="flex-1">{{ progress }}</span>
            <UButton
                :label="f.stopWaiting"
                color="neutral"
                variant="ghost"
                size="xs"
                data-testid="device-stop-waiting"
                @click="waiting?.cancel()"
            />
        </div>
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
                :provisioning="provisioning"
                :no-updated="NO_EVENT_DEVICE_ATTRS"
                :clock="clock"
            >
                <template #after="{attr}">
                    <UFormField
                        v-if="attr === 'last_seen'"
                        :label="f.portsLabel"
                        :description="f.portsDescription"
                    >
                        <UButton
                            :to="portsPath"
                            :label="f.ports"
                            icon="i-lucide-plug"
                            color="neutral"
                            variant="subtle"
                            data-testid="device-ports"
                        />
                    </UFormField>
                </template>
            </AttrdefForm>
        </div>
        <USeparator />
        <div class="flex flex-wrap items-center justify-end gap-2">
            <ConfirmButton
                :label="f.remove"
                :question="f.removeQuestion"
                :action="f.remove"
                variant="subtle"
                class="mr-auto"
                data-testid="device-remove"
                confirm-testid="device-remove-confirm"
                @confirm="remove"
            />
            <UButton
                :label="f.close"
                color="neutral"
                variant="ghost"
                to="/devices"
                data-testid="device-close"
            />
            <UButton
                :label="f.apply"
                :disabled="!form?.dirty || !connection.canWrite || !!progress"
                :loading="busy && !progress"
                data-testid="device-apply"
                @click="apply"
            />
        </div>
        <UModal
            :open="!!confirmation"
            :title="f.confirmTitle"
            :description="confirmation?.question"
            @update:open="open => !open && answerConfirmation(false)"
        >
            <template #footer>
                <div class="flex w-full justify-end gap-2">
                    <UButton
                        :label="f.cancel"
                        color="neutral"
                        variant="ghost"
                        @click="answerConfirmation(false)"
                    />
                    <UButton :label="f.confirm" data-testid="device-confirm-yes" @click="answerConfirmation(true)" />
                </div>
            </template>
        </UModal>
        <LeaveModal :open="leaveGuard.pending()" @answer="leaveGuard.respond" />
    </div>
</template>
