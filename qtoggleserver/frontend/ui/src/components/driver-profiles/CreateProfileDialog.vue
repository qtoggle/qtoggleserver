<script setup lang="ts">
import {computed, ref, watch} from 'vue'

import {getMatchingInstances, postDriverProfile, postMatchingInstances} from '@/api/endpoints'
import type {Driver} from '@/api/endpoints'
import type {DriverProfile, DriverProfileKind} from '@/api/types'
import {instanceLinks, profileBodyFrom, shareableParams} from '@/driver-profiles/driver-profiles'
import {MAX_DISPLAY_NAME} from '@/drivers/form'
import type {DriverItem} from '@/drivers/form'
import {useDataStore} from '@/stores/data'
import {strings} from '@/strings'
import {useDialogHistory} from '@/utils/dialog-history'
import {formatText} from '@/utils/format'
import {errorText, useErrorToast} from '@/utils/use-error-toast'

/**
 * Creates a profile with params of a peripheral or an event handler, which then uses it. If others have the same
 * values, it offers to use the profile for them, too.
 */
const props = defineProps<{
    kind: DriverProfileKind
    item: DriverItem & {id: string}
    drivers: Driver[]
}>()
const open = defineModel<boolean>('open', {required: true})
useDialogHistory(() => open.value, () => {
    open.value = false
})

const t = strings.driverProfiles.create

const data = useDataStore()
const showError = useErrorToast()

const name = ref('')
/** The names of the params, then the ids of the others that can use the profile. */
const selected = ref<Record<string, boolean>>({})
const error = ref<string | null>(null)
const busy = ref(false)
/** The new profile and the ids of the others with the same values, once there are any to ask about. */
const created = ref<{profile: DriverProfile, others: string[]} | null>(null)

const choices = computed(() => {
    if (!created.value) {
        return shareableParams(props.item, props.drivers).map(p => ({id: p.name, label: p.label, detail: p.value}))
    }
    const {others} = created.value

    return instanceLinks(props.kind, data, ({id}) => others.includes(id))
        .map(({id, label}) => ({id, label, detail: ''}))
})
const chosen = computed(() => choices.value.filter(({id}) => selected.value[id]).map(({id}) => id))
const canSubmit = computed(() => !!chosen.value.length && (!!created.value || !!name.value.trim()))

function selectAll(ids: string[]): void {
    selected.value = Object.fromEntries(ids.map(id => [id, true]))
}

watch(open, (isOpen) => {
    if (isOpen) {
        name.value = ''
        error.value = null
        created.value = null
        selectAll(choices.value.map(({id}) => id))
    }
}, {immediate: true})

/** The user may have closed the dialog in the meantime. */
function fail(e: unknown): void {
    if (open.value) {
        error.value = errorText(e)
    }
    else {
        showError(e)
    }
}

async function create(): Promise<void> {
    const body = profileBodyFrom(props.item, name.value.trim(), chosen.value)
    let profile: DriverProfile
    try {
        profile = await postDriverProfile(props.kind, body)
    }
    catch (e) {
        fail(e)
        return
    }

    // The server's event comes soon after; the form must know the profile before something uses it.
    data.setDriverProfile(props.kind, profile)
    try {
        await postMatchingInstances(props.kind, profile.id, [props.item.id])
        const others = await getMatchingInstances(props.kind, profile.id)
        if (others.length && open.value) {
            created.value = {profile, others}
            selectAll(others)
        }
        else {
            open.value = false
        }
    }
    catch (e) {
        // The profile is there, so another try would only add a second one
        open.value = false
        showError(e)
    }
}

async function useForOthers({id}: DriverProfile): Promise<void> {
    try {
        await postMatchingInstances(props.kind, id, chosen.value)
        open.value = false
    }
    catch (e) {
        fail(e)
    }
}

async function submit(): Promise<void> {
    if (!canSubmit.value || busy.value) {
        return
    }
    busy.value = true
    error.value = null
    await (created.value ? useForOthers(created.value.profile) : create())
    busy.value = false
}
</script>

<template>
    <UModal
        v-model:open="open"
        :title="created ? t.othersTitle : t.title"
        :description="created ? formatText(t.others[kind], {name: created.profile.display_name}) : t.description[kind]"
    >
        <template #body>
            <form
                id="create-profile"
                autocomplete="off"
                class="flex flex-col gap-5"
                data-testid="create-profile-dialog"
                @submit.prevent="submit"
            >
                <UFormField v-if="!created" :label="strings.drivers.displayName">
                    <UInput
                        v-model="name"
                        :maxlength="MAX_DISPLAY_NAME"
                        class="w-full"
                        autofocus
                        autocomplete="off"
                        data-testid="create-profile-name"
                    />
                </UFormField>
                <ul class="flex flex-col gap-3">
                    <li
                        v-for="choice in choices"
                        :key="choice.id"
                        class="flex items-center justify-between gap-4"
                        :data-choice="choice.id"
                    >
                        <USwitch v-model="selected[choice.id]" :label="choice.label" :disabled="busy" />
                        <span class="min-w-0 truncate text-sm text-muted">{{ choice.detail }}</span>
                    </li>
                </ul>
                <UAlert
                    v-if="error"
                    :description="error"
                    color="error"
                    variant="subtle"
                    icon="i-bi-exclamation-triangle"
                    data-testid="create-profile-error"
                />
            </form>
        </template>
        <template #footer>
            <div class="flex w-full justify-end gap-2">
                <UButton
                    :label="created ? t.notNow : strings.drivers.cancel"
                    color="neutral"
                    variant="outline"
                    data-testid="create-profile-cancel"
                    @click="open = false"
                />
                <UButton
                    type="submit"
                    form="create-profile"
                    :label="created ? t.use : t.create"
                    :loading="busy"
                    :disabled="!canSubmit"
                    data-testid="create-profile-submit"
                />
            </div>
        </template>
    </UModal>
</template>
