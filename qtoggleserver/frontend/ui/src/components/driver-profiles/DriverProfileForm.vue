<script setup lang="ts">
import {computed} from 'vue'

import {deleteDriverProfile, getDriverProfiles, patchDriverProfile} from '@/api/endpoints'
import type {Driver} from '@/api/endpoints'
import type {DriverProfile, DriverProfileKind} from '@/api/types'
import DriverEditForm from '@/components/drivers/DriverEditForm.vue'
import FormSection from '@/components/FormSection.vue'
import StatusDot from '@/components/ports/StatusDot.vue'
import {
    DRIVER_PROFILE_KINDS, dependentInstances, formValuesFrom, profileForm, profileFormErrors, profileLabel, profilePath
} from '@/driver-profiles/driver-profiles'
import {useDataStore} from '@/stores/data'
import {strings} from '@/strings'

import DriverProfileFields from './DriverProfileFields.vue'

const props = defineProps<{
    kind: DriverProfileKind
    profile: DriverProfile
    drivers: Driver[]
    reloadDrivers: () => Promise<void>
}>()
const emit = defineEmits<{leaving: [leaving: boolean]}>()

const t = strings.driverProfiles

const data = useDataStore()
const instances = computed(() => dependentInstances(props.kind, props.profile.id, data))

async function refresh(): Promise<void> {
    data.setDriverProfiles(props.kind, await getDriverProfiles(props.kind))
}
</script>

<template>
    <DriverEditForm
        :item="profile"
        :label="profileLabel(profile)"
        :drivers="drivers"
        :reload-drivers="reloadDrivers"
        :logic="profileForm"
        :values-from="formValuesFrom"
        :is-valid="(values, saved) => profileFormErrors(values, drivers, saved).valid"
        :change="body => patchDriverProfile(kind, profile.id, body)"
        :remove="() => deleteDriverProfile(kind, profile.id)"
        :in-use="instances.length > 0"
        :refresh="refresh"
        :path-of="id => profilePath(kind, id)"
        :list-path="DRIVER_PROFILE_KINDS[kind].path"
        :texts="t.form"
        test-prefix="profile"
        @leaving="emit('leaving', $event)"
    >
        <template #default="{values, update, saved, tried, unknownParams}">
            <DriverProfileFields
                :model-value="values"
                :drivers="drivers"
                :errors="profileFormErrors(values, drivers, saved)"
                :show-missing="tried"
                :unknown-params="unknownParams"
                fixed-driver
                test-prefix="profile"
                @update:model-value="update"
            />
        </template>
        <template #end>
            <FormSection
                :title="t.usedBy"
                :description="instances.length ? t.usedByDescription : undefined"
                class="first:border-t! first:pt-8!"
            >
                <p v-if="!instances.length" class="text-sm text-muted" data-testid="profile-not-used">
                    {{ t.notUsedYet[kind] }}
                </p>
                <ul v-else class="flex flex-col gap-3" data-testid="profile-instances">
                    <li v-for="instance in instances" :key="instance.id" class="flex min-w-0 items-center gap-2.5">
                        <StatusDot :status="instance.status" />
                        <ULink :to="instance.path" class="truncate" :data-instance="instance.id">
                            {{ instance.label }}
                        </ULink>
                    </li>
                </ul>
            </FormSection>
        </template>
    </DriverEditForm>
</template>
