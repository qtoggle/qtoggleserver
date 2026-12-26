<script setup lang="ts">
import type {DriverProfileKind} from '@/api/types'
import AddDriverProfileForm from '@/components/driver-profiles/AddDriverProfileForm.vue'
import DriversLoader from '@/components/drivers/DriversLoader.vue'
import PageContainer from '@/components/PageContainer.vue'
import {DRIVER_PROFILE_KINDS, profileLabel, profilePath} from '@/driver-profiles/driver-profiles'
import {useProfileDrivers} from '@/driver-profiles/drivers'
import {useDriverItem} from '@/drivers/item-page'
import {useDataStore} from '@/stores/data'
import {strings} from '@/strings'
import {usePageCrumbs} from '@/utils/page-crumbs'

const props = defineProps<{kind: DriverProfileKind}>()

const data = useDataStore()
const {section, path} = DRIVER_PROFILE_KINDS[props.kind]
const {drivers} = useProfileDrivers(props.kind)
const {id, item: original} = useDriverItem('profile', () => data.driverProfiles[props.kind], path)

usePageCrumbs(() => [
    section,
    {label: strings.driverProfiles.title, to: path},
    ...(original.value ? [{label: profileLabel(original.value), to: profilePath(props.kind, original.value.id)}] : []),
    {label: strings.driverProfiles.form.duplicate}
])
</script>

<template>
    <PageContainer>
        <template v-if="original">
            <AddDriverProfileForm
                v-if="drivers"
                :key="id!"
                :kind="kind"
                :drivers="drivers"
                :original="original"
            />
            <DriversLoader v-else />
        </template>
    </PageContainer>
</template>
