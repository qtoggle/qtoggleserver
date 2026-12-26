<script setup lang="ts">
import type {DriverProfileKind} from '@/api/types'
import AddDriverProfileForm from '@/components/driver-profiles/AddDriverProfileForm.vue'
import DriversLoader from '@/components/drivers/DriversLoader.vue'
import PageContainer from '@/components/PageContainer.vue'
import {DRIVER_PROFILE_KINDS} from '@/driver-profiles/driver-profiles'
import {useProfileDrivers} from '@/driver-profiles/drivers'
import {strings} from '@/strings'
import {usePageCrumbs} from '@/utils/page-crumbs'

const props = defineProps<{kind: DriverProfileKind}>()

const {section, path} = DRIVER_PROFILE_KINDS[props.kind]
const {drivers} = useProfileDrivers(props.kind)

usePageCrumbs(() => [section, {label: strings.driverProfiles.title, to: path}, {label: strings.driverProfiles.add}])
</script>

<template>
    <PageContainer>
        <AddDriverProfileForm v-if="drivers" :kind="kind" :drivers="drivers" />
        <DriversLoader v-else />
    </PageContainer>
</template>
