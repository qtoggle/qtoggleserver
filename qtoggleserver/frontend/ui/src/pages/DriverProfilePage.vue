<script setup lang="ts">
import type {DriverProfileKind} from '@/api/types'
import DriverProfileForm from '@/components/driver-profiles/DriverProfileForm.vue'
import DriversLoader from '@/components/drivers/DriversLoader.vue'
import PageContainer from '@/components/PageContainer.vue'
import {DRIVER_PROFILE_KINDS, profileLabel} from '@/driver-profiles/driver-profiles'
import {useProfileDrivers} from '@/driver-profiles/drivers'
import {useDriverItem} from '@/drivers/item-page'
import {useDataStore} from '@/stores/data'
import {strings} from '@/strings'
import {usePageCrumbs} from '@/utils/page-crumbs'

const props = defineProps<{kind: DriverProfileKind}>()

const data = useDataStore()
const {section, path} = DRIVER_PROFILE_KINDS[props.kind]
const {drivers, reload: reloadDrivers} = useProfileDrivers(props.kind)
const {id, item: profile, leaving} = useDriverItem('profile', () => data.driverProfiles[props.kind], path)

usePageCrumbs(() => [
    section,
    {label: strings.driverProfiles.title, to: path},
    ...(profile.value ? [{label: profileLabel(profile.value), testid: 'profile-title'}] : [])
])
</script>

<template>
    <PageContainer>
        <template v-if="profile">
            <DriverProfileForm
                v-if="drivers"
                :key="id!"
                :kind="kind"
                :profile="profile"
                :drivers="drivers"
                :reload-drivers="reloadDrivers"
                @leaving="leaving = $event"
            />
            <DriversLoader v-else />
        </template>
    </PageContainer>
</template>
