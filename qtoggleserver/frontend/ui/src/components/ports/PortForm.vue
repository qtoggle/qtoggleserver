<script setup lang="ts">
import {useEventListener, useIntervalFn} from '@vueuse/core'
import {computed, ref, watch} from 'vue'
import {onBeforeRouteLeave, onBeforeRouteUpdate, useRouter} from 'vue-router'

import {deletePort, getPort, patchPort, patchPortValue} from '@/api/endpoints'
import {APIError} from '@/api/errors'
import type {Port, SlaveDevice} from '@/api/types'
import {invalidFieldError} from '@/attrdefs/expressions'
import {buildPortAttrdefs, provisioningNames, valueAttrdef} from '@/attrdefs/port'
import AttrdefForm from '@/components/attrdefs/AttrdefForm.vue'
import ConfirmButton from '@/components/ConfirmButton.vue'
import {config} from '@/config'
import {localId} from '@/ports/ports'
import {useConnectionStore} from '@/stores/connection'
import {useDataStore} from '@/stores/data'
import {strings} from '@/strings'

const props = defineProps<{port: Port, slave: SlaveDevice | null}>()
const emit = defineEmits<{removing: [removing: boolean]}>()

/** Refresh the last read time this often, in milliseconds, as the old UI did. */
const LAST_READ_REFRESH = 10 * 1000
const TICK = 1000

const data = useDataStore()
const connection = useConnectionStore()
const router = useRouter()
const toast = useToast()

const form = ref<InstanceType<typeof AttrdefForm> | null>(null)
const busy = ref(false)
const leaving = ref(false)

const deviceName = computed(() => props.slave?.name ?? data.mainDevice?.name ?? '')
const listPath = computed(() => `/ports/${encodeURIComponent(deviceName.value)}`)
const portPath = computed(() => `${listPath.value}/${encodeURIComponent(localId(props.port.id, props.slave))}`)
const deviceLabel = computed(() => {
    const attrs = props.slave ? props.slave.attrs : data.mainDevice
    return attrs?.display_name || attrs?.name || deviceName.value
})
const devicePath = computed(() => props.slave ? `/devices/${encodeURIComponent(props.slave.name)}` : '/settings')
const canRemove = computed(() => !!props.port.virtual && (!props.slave || props.slave.online))

const lastRead = ref<unknown>(props.port.last_read)
watch(() => props.port.last_read, (value) => {
    lastRead.value = value
})
// The shown "time ago" is worked out again on every tick.
const clock = ref(0)
const attrs = computed(() => ({...props.port, last_read: lastRead.value}))

const defs = computed(() => {
    const entries = buildPortAttrdefs(props.port)
    return props.port.enabled ? [{name: 'value', def: valueAttrdef(props.port)}, ...entries] : entries
})
const provisioning = computed(() => provisioningNames(props.port))
const lastHistoryName = computed(() => defs.value.filter(entry => entry.name.includes('history_')).at(-1)?.name)

useIntervalFn(() => {
    clock.value++
}, TICK)

let refreshing = false
useIntervalFn(async () => {
    // A slow device must not pile up requests, and a port being removed has nothing left to read.
    if (refreshing || leaving.value || !('last_read' in props.port)) {
        return
    }
    refreshing = true
    try {
        lastRead.value = (await getPort(props.port.id)).last_read
    }
    catch {
        // Keep showing the last known time; the next refresh tries again.
    }
    finally {
        refreshing = false
    }
}, LAST_READ_REFRESH)

function showError(error: unknown): void {
    toast.add({title: error instanceof APIError ? error.pretty : String(error), color: 'error'})
}

async function apply(): Promise<void> {
    const current = form.value
    if (!current || busy.value || !current.validate()) {
        return
    }

    const {value, ...changed} = current.changes()
    busy.value = true
    try {
        if (Object.keys(changed).length) {
            try {
                await patchPort(props.port.id, changed)
            }
            catch (e) {
                const invalid = invalidFieldError(e)
                if (invalid && current.setError(invalid.field, invalid.message)) {
                    return
                }
                throw e
            }
            current.markApplied(Object.keys(changed))
        }
        if (value !== undefined) {
            await patchPortValue(props.port.id, value as boolean | number)
            current.markApplied(['value'])
        }
        toast.add({title: strings.ports.form.updated, color: 'success'})
    }
    catch (e) {
        showError(e)
    }
    finally {
        busy.value = false
    }
}

async function remove(): Promise<void> {
    // The server's `port-remove` event may come before the answer; the page must not treat that as an error.
    leaving.value = true
    emit('removing', true)
    try {
        await deletePort(localId(props.port.id, props.slave), props.slave?.name ?? null)
        await router.replace(listPath.value)
    }
    catch (e) {
        leaving.value = false
        emit('removing', false)
        showError(e)
    }
}

const leaveAnswer = ref<((leave: boolean) => void) | null>(null)

function answerLeave(leave: boolean): void {
    leaveAnswer.value?.(leave)
    leaveAnswer.value = null
}

function askLeave(): boolean | Promise<boolean> {
    if (!form.value?.dirty || leaving.value) {
        return true
    }

    return new Promise((resolve) => {
        leaveAnswer.value = resolve
    })
}

onBeforeRouteLeave(askLeave)
onBeforeRouteUpdate(askLeave)
useEventListener(window, 'beforeunload', (event) => {
    if (form.value?.dirty && !leaving.value) {
        event.preventDefault()
    }
})
</script>

<template>
    <div class="flex flex-col gap-5" data-testid="port-form">
        <UFormField
            v-if="config.slaves_enabled"
            :label="strings.ports.form.device"
            :description="strings.ports.form.deviceDescription"
            orientation="horizontal"
            :ui="{container: 'flex flex-col items-end'}"
        >
            <UButton
                :to="devicePath"
                :label="deviceLabel"
                icon="i-lucide-cpu"
                variant="link"
                class="px-0"
                data-testid="port-device"
            />
        </UFormField>
        <AttrdefForm
            ref="form"
            :defs="defs"
            :attrs="attrs"
            :provisioning="provisioning"
            :clock="clock"
        >
            <template #after="{attr}">
                <UFormField
                    v-if="attr === lastHistoryName"
                    :label="strings.ports.form.historyLabel"
                    :description="strings.ports.form.historyDescription"
                >
                    <UButton
                        :to="`${portPath}/history`"
                        :label="strings.ports.form.history"
                        icon="i-lucide-chart-line"
                        color="neutral"
                        variant="subtle"
                        data-testid="port-history"
                    />
                </UFormField>
            </template>
        </AttrdefForm>
        <USeparator />
        <div class="flex flex-wrap items-center justify-end gap-2">
            <ConfirmButton
                v-if="canRemove"
                :label="strings.ports.form.remove"
                :question="strings.ports.form.removeQuestion"
                :action="strings.ports.form.remove"
                variant="subtle"
                class="mr-auto"
                data-testid="port-remove"
                confirm-testid="port-remove-confirm"
                @confirm="remove"
            />
            <UButton
                :label="strings.ports.form.close"
                color="neutral"
                variant="ghost"
                :to="listPath"
                data-testid="port-close"
            />
            <UButton
                :label="strings.ports.form.apply"
                :disabled="!form?.dirty || !connection.canWrite"
                :loading="busy"
                data-testid="port-apply"
                @click="apply"
            />
        </div>
        <UModal
            :open="!!leaveAnswer"
            :title="strings.ports.form.leaveTitle"
            :description="strings.ports.form.leaveQuestion"
            @update:open="open => !open && answerLeave(false)"
        >
            <template #footer>
                <div class="flex w-full justify-end gap-2">
                    <UButton
                        :label="strings.ports.form.stay"
                        color="neutral"
                        variant="ghost"
                        @click="answerLeave(false)"
                    />
                    <UButton :label="strings.ports.form.leave" data-testid="leave-confirm" @click="answerLeave(true)" />
                </div>
            </template>
        </UModal>
    </div>
</template>
