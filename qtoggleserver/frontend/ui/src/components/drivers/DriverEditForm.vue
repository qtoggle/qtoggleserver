<script setup lang="ts" generic="I extends DriverItem & {id: string, error: string | null}, V extends DriverFormValues">
import {computed, ref, useTemplateRef, watch} from 'vue'
import type {Ref} from 'vue'
import {useRouter} from 'vue-router'

import type {Driver} from '@/api/endpoints'
import {APIError} from '@/api/errors'
import type {DriverProfileKind} from '@/api/types'
import CreateProfileDialog from '@/components/driver-profiles/CreateProfileDialog.vue'
import FormActionBar from '@/components/FormActionBar.vue'
import LeaveModal from '@/components/LeaveModal.vue'
import {shareableParams} from '@/driver-profiles/driver-profiles'
import {findDriver, unknownParams, withServerChanges} from '@/drivers/form'
import type {DriverFormLogic, DriverFormValues, DriverItem} from '@/drivers/form'
import {useConnectionStore} from '@/stores/connection'
import {strings} from '@/strings'
import {usePageActions} from '@/utils/page-actions'
import type {PageAction} from '@/utils/page-actions'
import {showFirstError} from '@/utils/show-first-error'
import {confirm} from '@/utils/use-confirm'
import {useErrorToast} from '@/utils/use-error-toast'
import {useLeaveGuard} from '@/utils/use-leave-guard'

/** The form around the fields of something that a driver runs, which applies changes and can remove it. */
const props = defineProps<{
    item: I
    /** What users call it. */
    label: string
    drivers: Driver[]
    reloadDrivers: () => Promise<void>
    logic: DriverFormLogic<V>
    valuesFrom: (item: I, drivers: Driver[]) => V
    /** Whether the values can be sent, given those that the server has. */
    isValid: (values: V, saved: V) => boolean
    /** These three talk to the server. */
    change: (body: Record<string, unknown>) => Promise<I>
    remove: () => Promise<void>
    /** Something else needs it, so it can't be removed. */
    inUse?: boolean
    /** The kind of profiles that it can use, if any. */
    profileKind?: DriverProfileKind
    /** Load everything again, after a change failed. */
    refresh: () => Promise<void>
    pathOf: (id: string) => string
    listPath: string
    texts: {duplicate: string, remove: string, removeTitle: string, removeText: string}
    testPrefix: string
    /** Actions that use the saved values, so they wait until changes are applied. */
    actions?: PageAction[]
}>()
const emit = defineEmits<{
    leaving: [leaving: boolean]
    /** A change gave it another id. */
    renamed: [item: I]
}>()

const connection = useConnectionStore()
const router = useRouter()
const showError = useErrorToast()

const form = useTemplateRef('form')
const base = ref(props.valuesFrom(props.item, props.drivers)) as Ref<V>
const values = ref(props.valuesFrom(props.item, props.drivers)) as Ref<V>
const tried = ref(false)
const busy = ref(false)
const leaving = ref(false)
const apiError = ref<string | null>(null)
/** Something that the user has edited was also changed elsewhere. */
const conflict = ref(false)
const creatingProfile = ref(false)

const dirty = computed(() => !props.logic.formValuesEqual(values.value, base.value, props.drivers))

/** Without its driver, nothing can be told about its params, so it can only be removed. */
const locked = computed(() => !!props.item.error && !findDriver(props.drivers, props.item.driver)?.params)

const canCreateProfile = computed(() => (
    props.profileKind && !locked.value && !props.item.profile_id &&
    shareableParams(props.item, props.drivers).length > 0
))

usePageActions(() => [
    ...(props.actions ?? []).map(action => ({...action, disabled: action.disabled || dirty.value})),
    ...(locked.value
        ? []
        : [{
                label: props.texts.duplicate, icon: 'i-bi-copy', testid: `${props.testPrefix}-duplicate`,
                to: `${props.pathOf(props.item.id)}/duplicate`
            }]),
    ...(canCreateProfile.value
        ? [{
                label: strings.driverProfiles.create.action, icon: 'i-bi-card-list',
                testid: `${props.testPrefix}-create-profile`,
                // The profile gets the saved values, not those that are being edited
                disabled: dirty.value,
                onSelect: () => {
                    creatingProfile.value = true
                }
            }]
        : []),
    {
        label: props.texts.remove, icon: 'i-bi-trash', danger: true, testid: `${props.testPrefix}-remove`,
        disabled: props.inUse, onSelect: confirmRemove
    }
])

/** Show other values without changing the view. */
function show(next: V): void {
    values.value = values.value.json === null ? next : props.logic.inView(next, true, props.drivers)
}

// Changes from the server show up, except where the user has edited the same thing.
watch(() => props.valuesFrom(props.item, props.drivers), (next) => {
    const {logic, drivers} = props
    const old = values.value
    const merged = withServerChanges(old, base.value, next)
    const broken = old.json !== null && logic.hasBrokenJSON(old, drivers)
    if (broken) {
        // A text with errors can't take the changes
        conflict.value ||= !logic.formValuesEqual(next, base.value, drivers)
    }
    else {
        conflict.value ||= merged.conflict
        // Events that change nothing here must not disturb a JSON text that is being edited
        if (!logic.formValuesEqual(old, merged.values, drivers)) {
            show(merged.values)
        }
    }
    base.value = next
}, {deep: true})
watch(dirty, () => {
    conflict.value &&= dirty.value
})

function setLeaving(value: boolean): void {
    leaving.value = value
    emit('leaving', value)
}

async function apply(): Promise<void> {
    if (!dirty.value || busy.value) {
        return
    }
    tried.value = true
    if (!props.isValid(values.value, base.value)) {
        await showFirstError(form.value)
        return
    }

    busy.value = true
    apiError.value = null
    const sent = values.value
    setLeaving(true)
    try {
        const item = await props.change(props.logic.patchBody(sent, base.value, props.drivers))
        // The server's event shows the change, and tells the user about it; a renamed one needs its new place now.
        const renamed = item.id !== props.item.id
        if (renamed) {
            emit('renamed', item)
        }
        // The server describes a driver that is not in the list once something uses it.
        if (sent.custom) {
            await props.reloadDrivers()
        }
        base.value = props.valuesFrom(item, props.drivers)
        show(base.value)
        tried.value = false
        if (renamed) {
            await router.replace(props.pathOf(item.id))
        }
    }
    catch (e) {
        apiError.value = e instanceof APIError ? e.pretty : String(e)
        // The server may have rebuilt it before failing, so what the store holds can be out of date.
        await props.refresh().catch(() => undefined)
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
    const {remove: action, removeTitle: title, removeText: description} = props.texts
    if (await confirm({title, name: props.label, description, action, danger: true})) {
        await removeItem()
    }
}

async function removeItem(): Promise<void> {
    setLeaving(true)
    try {
        await props.remove()
        await router.replace(props.listPath)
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
        :data-testid="`${testPrefix}-form`"
        @submit.prevent="apply"
    >
        <UAlert
            v-if="item.error"
            :title="strings.drivers.unavailableTitle"
            color="error"
            variant="subtle"
            icon="i-bi-exclamation-triangle"
            class="mb-6"
            :data-testid="`${testPrefix}-unavailable`"
        >
            <template #description>
                <p class="wrap-break-word">
                    {{ item.error }}
                </p>
                <p class="mt-2">
                    {{ locked ? strings.drivers.unavailableLocked : strings.drivers.unavailableFix }}
                </p>
            </template>
        </UAlert>
        <UAlert
            v-if="conflict && !busy"
            :description="strings.drivers.changedMeanwhile"
            color="warning"
            variant="subtle"
            icon="i-bi-exclamation-triangle"
            class="mb-6"
            :data-testid="`${testPrefix}-conflict`"
        />
        <slot
            v-if="!locked"
            :values="values"
            :update="(next: V) => values = next"
            :saved="base"
            :tried="tried"
            :unknown-params="unknownParams(item, drivers)"
        />
        <!-- What shows even without the driver -->
        <slot name="end" />
        <UAlert
            v-if="apiError"
            :description="apiError"
            color="error"
            variant="subtle"
            icon="i-bi-exclamation-triangle"
            class="mb-6"
            :data-testid="`${testPrefix}-error`"
        />
        <FormActionBar
            :visible="dirty"
            :can-apply="connection.canWrite"
            :busy="busy"
            :test-prefix="testPrefix"
            submit
            @discard="discard"
            @apply="apply"
        />
        <CreateProfileDialog
            v-if="profileKind"
            v-model:open="creatingProfile"
            :kind="profileKind"
            :item="item"
            :drivers="drivers"
        />
        <LeaveModal :open="leaveGuard.pending()" @answer="leaveGuard.respond" />
    </form>
</template>
