<script setup lang="ts">
import {useIntervalFn} from '@vueuse/core'
import {computed, ref, watch} from 'vue'
import {useRouter} from 'vue-router'

import {deletePort, getPort, patchPort, patchPortValue} from '@/api/endpoints'
import type {Port, SlaveDevice} from '@/api/types'
import {invalidFieldError} from '@/attrdefs/expressions'
import {buildPortAttrdefs, provisioningNames, valueAttrdef} from '@/attrdefs/port'
import AttrdefForm from '@/components/attrdefs/AttrdefForm.vue'
import FormActionBar from '@/components/FormActionBar.vue'
import FormSection from '@/components/FormSection.vue'
import LeaveModal from '@/components/LeaveModal.vue'
import {config} from '@/config'
import {localId} from '@/ports/ports'
import {useConnectionStore} from '@/stores/connection'
import {useDataStore} from '@/stores/data'
import {strings} from '@/strings'
import {expectEvent} from '@/sync/expected'
import {confirm} from '@/utils/use-confirm'
import {useErrorToast} from '@/utils/use-error-toast'
import {useLeaveGuard} from '@/utils/use-leave-guard'

const props = defineProps<{port: Port, slave: SlaveDevice | null}>()
const emit = defineEmits<{removing: [removing: boolean]}>()

/** Refresh the last read time this often, in milliseconds, as the old UI did. */
const LAST_READ_REFRESH = 10 * 1000
const TICK = 1000

const data = useDataStore()
const connection = useConnectionStore()
const router = useRouter()
const toast = useToast()
const showError = useErrorToast()

const form = ref<InstanceType<typeof AttrdefForm> | null>(null)
const busy = ref(false)
const leaving = ref(false)

const canApply = computed(() => !!form.value?.dirty && connection.canWrite)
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

async function apply(): Promise<void> {
    const current = form.value
    if (!current || busy.value || !current.validate()) {
        return
    }

    const {value, ...changed} = current.changes()
    busy.value = true
    try {
        if (Object.keys(changed).length) {
            // Our own change must not show up as news.
            const expected = expectEvent('port-update', {id: props.port.id})
            try {
                await patchPort(props.port.id, changed)
            }
            catch (e) {
                expected.cancel()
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

async function confirmRemove(): Promise<void> {
    const f = strings.ports.form
    const name = props.port.display_name || props.port.id
    if (await confirm({title: f.removeTitle, name, description: f.removeText, action: f.removeAction, danger: true})) {
        await remove()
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

const leaveGuard = useLeaveGuard(() => !!form.value?.dirty && !leaving.value)
</script>

<template>
    <div class="flex flex-col" data-testid="port-form">
        <AttrdefForm
            ref="form"
            :defs="defs"
            :attrs="attrs"
            :provisioning="provisioning"
            :clock="clock"
            @submit="canApply && apply()"
        >
            <template #before>
                <FormSection
                    v-if="config.slaves_enabled"
                    :title="strings.ports.form.device"
                    :description="strings.ports.form.deviceDescription"
                >
                    <div>
                        <UButton
                            :to="devicePath"
                            :label="deviceLabel"
                            icon="i-lucide-cpu"
                            variant="link"
                            class="px-0"
                            data-testid="port-device"
                        />
                    </div>
                </FormSection>
            </template>
            <template #after="{attr}">
                <UFormField
                    v-if="attr === lastHistoryName && config.history_enabled"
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
        <FormSection
            v-if="canRemove"
            :title="strings.form.dangerTitle"
            :description="strings.ports.form.dangerDescription"
            danger
        >
            <div>
                <UButton
                    :label="strings.ports.form.remove"
                    icon="i-lucide-trash-2"
                    color="error"
                    variant="subtle"
                    data-testid="port-remove"
                    @click="confirmRemove"
                />
            </div>
        </FormSection>
        <FormActionBar
            :visible="!!form?.dirty"
            :can-apply="canApply"
            :busy="busy"
            test-prefix="port"
            @discard="form?.reset()"
            @apply="apply"
        />
        <LeaveModal :open="leaveGuard.pending()" @answer="leaveGuard.respond" />
    </div>
</template>
