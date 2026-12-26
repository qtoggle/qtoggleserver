<script setup lang="ts">
import type {DriverProfileKind} from '@/api/types'
import DriverProfileList from '@/components/driver-profiles/DriverProfileList.vue'
import {DRIVER_PROFILE_KINDS} from '@/driver-profiles/driver-profiles'
import {useDataStore} from '@/stores/data'
import {strings} from '@/strings'
import {usePageCrumbs} from '@/utils/page-crumbs'

const props = defineProps<{kind: DriverProfileKind}>()

const data = useDataStore()

usePageCrumbs(() => [DRIVER_PROFILE_KINDS[props.kind].section, {label: strings.driverProfiles.title}])
</script>

<template>
    <div class="flex min-h-full shrink-0 flex-col gap-4">
        <DriverProfileList v-if="data.loaded" :kind="kind" />
    </div>
</template>
