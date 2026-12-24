<script setup lang="ts">
import {computed, ref, useTemplateRef, watch} from 'vue'
import {useRouter} from 'vue-router'

import {deletePeripheral, getPeripherals, patchPeripheral} from '@/api/endpoints'
import type {PeripheralDriver} from '@/api/endpoints'
import {APIError} from '@/api/errors'
import type {Peripheral} from '@/api/types'
import FormActionBar from '@/components/FormActionBar.vue'
import LeaveModal from '@/components/LeaveModal.vue'
import {
    formErrors, formValuesEqual, formValuesFrom, inView, patchBody, unknownParams
} from '@/peripherals/peripherals'
import type {PeripheralFormValues} from '@/peripherals/peripherals'
import {portCountText} from '@/ports/ports'
import {useConnectionStore} from '@/stores/connection'
import {useDataStore} from '@/stores/data'
import {strings} from '@/strings'
import {usePageActions} from '@/utils/page-actions'
import {showFirstError} from '@/utils/show-first-error'
import {confirm} from '@/utils/use-confirm'
import {useErrorToast} from '@/utils/use-error-toast'
import {useLeaveGuard} from '@/utils/use-leave-guard'

import PeripheralFields from './PeripheralFields.vue'

const props = defineProps<{
    peripheral: Peripheral
    drivers: PeripheralDriver[]
    reloadDrivers: () => Promise<void>
}>()
const emit = defineEmits<{leaving: [leaving: boolean]}>()

const t = strings.peripherals.form

const data = useDataStore()
const connection = useConnectionStore()
const router = useRouter()
const showError = useErrorToast()

const form = useTemplateRef('form')
const base = ref(formValuesFrom(props.peripheral, props.drivers))
const values = ref(formValuesFrom(props.peripheral, props.drivers))
const tried = ref(false)
const busy = ref(false)
const leaving = ref(false)
const apiError = ref<string | null>(null)

const readonly = computed(() => props.peripheral.static)
const portCount = computed(() => {
    const count = props.peripheral.ports.length
    return count ? portCountText(count) : strings.peripherals.ports.none
})
const errors = computed(() => formErrors(values.value, data.slaves, props.drivers, base.value))
const dirty = computed(() => !readonly.value && !formValuesEqual(values.value, base.value, props.drivers))

usePageActions(() => readonly.value
    ? null
    : [{label: t.remove, icon: 'i-bi-trash', danger: true, testid: 'peripheral-remove', onSelect: confirmRemove}])

/** Show other values without changing the view. */
function show(next: PeripheralFormValues): void {
    values.value = values.value.json === null ? next : inView(next, true, props.drivers)
}

// Changes from the server show up, unless the user is in the middle of editing.
watch(() => formValuesFrom(props.peripheral, props.drivers), (next) => {
    // Events that change nothing here must not disturb a JSON text that is being edited
    if (!dirty.value && !formValuesEqual(values.value, next, props.drivers)) {
        show(next)
    }
    base.value = next
}, {deep: true})

function setLeaving(value: boolean): void {
    leaving.value = value
    emit('leaving', value)
}

async function apply(): Promise<void> {
    if (!dirty.value || busy.value) {
        return
    }
    tried.value = true
    if (!errors.value.valid) {
        await showFirstError(form.value)
        return
    }

    busy.value = true
    apiError.value = null
    const sent = values.value
    setLeaving(true)
    try {
        const peripheral = await patchPeripheral(props.peripheral.id, patchBody(sent, base.value, props.drivers))
        // The server's event shows the change, and tells the user about it; a renamed one needs its new place now.
        if (peripheral.id !== props.peripheral.id) {
            data.setPeripheral(peripheral, props.peripheral.id)
        }
        // The server describes a driver that is not in the list once a peripheral uses it.
        if (sent.custom) {
            await props.reloadDrivers()
        }
        base.value = formValuesFrom(peripheral, props.drivers)
        show(base.value)
        tried.value = false
        if (peripheral.id !== props.peripheral.id) {
            await router.replace(`/peripherals/${encodeURIComponent(peripheral.id)}`)
        }
    }
    catch (e) {
        apiError.value = e instanceof APIError ? e.pretty : String(e)
        // The server may have rebuilt the peripheral before failing, so what the store holds can be out of date.
        await getPeripherals().then(items => data.setPeripherals(items), () => undefined)
    }
    finally {
        busy.value = false
        setLeaving(false)
    }
}

function discard(): void {
    show(base.value)
    tried.value = false
    apiError.value = null
}

async function confirmRemove(): Promise<void> {
    const name = props.peripheral.display_name || props.peripheral.id
    if (await confirm({title: t.removeTitle, name, description: t.removeText, action: t.removeAction, danger: true})) {
        await remove()
    }
}

async function remove(): Promise<void> {
    setLeaving(true)
    try {
        await deletePeripheral(props.peripheral.id)
        await router.replace('/peripherals')
    }
    catch (e) {
        setLeaving(false)
        showError(e)
    }
}

const leaveGuard = useLeaveGuard(() => dirty.value && !leaving.value)
</script>

<template>
    <form
        ref="form"
        autocomplete="off"
        novalidate
        class="flex flex-col"
        data-testid="peripheral-form"
        @submit.prevent="apply"
    >
        <UAlert
            v-if="readonly"
            :description="t.static"
            color="info"
            variant="subtle"
            icon="i-bi-lock"
            class="mb-6"
            data-testid="peripheral-static"
        />
        <PeripheralFields
            v-model="values"
            :drivers="drivers"
            :errors="errors"
            :show-missing="tried"
            :unknown-params="unknownParams(peripheral, drivers)"
            test-prefix="peripheral"
            :readonly="readonly"
        >
            <template #general>
                <!-- The id comes from the server, so it shows as text, like the other forms' read-only fields. -->
                <div class="flex items-center justify-between gap-4 text-sm">
                    <span class="font-medium">{{ t.id }}</span>
                    <span class="text-muted" data-testid="peripheral-id">{{ peripheral.id }}</span>
                </div>
                <div class="flex items-center gap-4 text-sm">
                    <span class="mr-auto font-medium">{{ t.ports }}</span>
                    <span class="text-muted" data-testid="peripheral-port-count">{{ portCount }}</span>
                    <UButton
                        v-if="peripheral.ports.length"
                        :to="`/peripherals/${encodeURIComponent(peripheral.id)}/ports`"
                        :label="t.showPorts"
                        icon="i-bi-plug"
                        color="neutral"
                        variant="outline"
                        size="sm"
                        data-testid="peripheral-show-ports"
                    />
                </div>
            </template>
        </PeripheralFields>
        <UAlert
            v-if="apiError"
            :description="apiError"
            color="error"
            variant="subtle"
            icon="i-bi-exclamation-triangle"
            class="mb-6"
            data-testid="peripheral-error"
        />
        <FormActionBar
            :visible="dirty"
            :can-apply="connection.canWrite"
            :busy="busy"
            test-prefix="peripheral"
            submit
            @discard="discard"
            @apply="apply"
        />
        <LeaveModal :open="leaveGuard.pending()" @answer="leaveGuard.respond" />
    </form>
</template>
