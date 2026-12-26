<script setup lang="ts">
import {computed, ref} from 'vue'

import {postDriverProfile} from '@/api/endpoints'
import type {Driver} from '@/api/endpoints'
import type {DriverProfile, DriverProfileKind} from '@/api/types'
import DriverAddForm from '@/components/drivers/DriverAddForm.vue'
import {
    DRIVER_PROFILE_KINDS, copyOfProfile, emptyFormValues, profileForm, profileFormErrors, profilePath
} from '@/driver-profiles/driver-profiles'
import {useDataStore} from '@/stores/data'

import DriverProfileFields from './DriverProfileFields.vue'

const props = defineProps<{
    kind: DriverProfileKind
    drivers: Driver[]
    /** Start with a copy of this one. */
    original?: DriverProfile
}>()

const data = useDataStore()
const initial = props.original ? copyOfProfile(props.original, props.drivers) : emptyFormValues()
const values = ref(initial)
const errors = computed(() => profileFormErrors(values.value, props.drivers))
const dirty = computed(() => !profileForm.formValuesEqual(values.value, initial, props.drivers))

async function add(): Promise<string> {
    const profile = await postDriverProfile(props.kind, profileForm.addBody(values.value, props.drivers))
    // The server's event comes soon after; the page of the profile must not wait for it.
    data.setDriverProfile(props.kind, profile)

    return profilePath(props.kind, profile.id)
}
</script>

<template>
    <DriverAddForm
        v-slot="{tried}"
        :valid="errors.valid"
        :dirty="dirty"
        :add="add"
        :cancel-path="original ? profilePath(kind, original.id) : DRIVER_PROFILE_KINDS[kind].path"
        test-prefix="add-profile"
    >
        <DriverProfileFields
            v-model="values"
            :drivers="drivers"
            :errors="errors"
            :show-missing="tried"
            test-prefix="add-profile"
        />
    </DriverAddForm>
</template>
