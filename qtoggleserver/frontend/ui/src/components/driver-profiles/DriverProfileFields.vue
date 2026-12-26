<script setup lang="ts">
import type {Driver} from '@/api/endpoints'
import DriverFormFields from '@/components/drivers/DriverFormFields.vue'
import {profileForm} from '@/driver-profiles/driver-profiles'
import type {DriverFormErrors, DriverFormValues} from '@/drivers/form'
import {strings} from '@/strings'

defineProps<{
    drivers: Driver[]
    errors: DriverFormErrors
    showMissing?: boolean
    unknownParams?: string[]
    /** It is saved, so its driver can't change. */
    fixedDriver?: boolean
    testPrefix: string
}>()
const values = defineModel<DriverFormValues>({required: true})
</script>

<template>
    <DriverFormFields
        v-model="values"
        :drivers="drivers"
        :logic="profileForm"
        :errors="errors"
        :show-missing="showMissing"
        :unknown-params="unknownParams"
        :fixed-driver="fixedDriver"
        :texts="strings.driverProfiles.form"
        :test-prefix="testPrefix"
    />
</template>
