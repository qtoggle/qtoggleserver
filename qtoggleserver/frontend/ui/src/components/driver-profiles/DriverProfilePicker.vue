<script setup lang="ts" generic="V extends DriverFormValues">
import {computed} from 'vue'

import type {Driver} from '@/api/endpoints'
import type {DriverProfileKind} from '@/api/types'
import ChoiceSelect from '@/components/attrdefs/ChoiceSelect.vue'
import TipButton from '@/components/TipButton.vue'
import {DRIVER_PROFILE_KINDS, profileLabel, profilePath} from '@/driver-profiles/driver-profiles'
import {availableProfiles, withProfile} from '@/drivers/form'
import type {DriverFormValues} from '@/drivers/form'
import {collator} from '@/ports/devices'
import {strings} from '@/strings'

/** Picks one of the driver's profiles, or none, with links to it and to all profiles. */
const props = defineProps<{
    kind: DriverProfileKind
    drivers: Driver[]
    error: string | null
    testPrefix: string
}>()
const values = defineModel<V>({required: true})

const NONE = '__none__'

const t = strings.drivers.profile

const profiles = computed(() => availableProfiles(values.value, props.drivers))
const known = computed(() => profiles.value.some(({id}) => id === values.value.profileId))
const items = computed(() => [
    {value: NONE, label: t.none},
    ...(values.value.profileId !== null && !known.value ? [{value: values.value.profileId, label: t.unknown}] : []),
    ...profiles.value
        .map(profile => ({value: profile.id, label: profileLabel(profile)}))
        .sort((a, b) => collator.compare(a.label, b.label))
])
const picked = computed({
    get: () => values.value.profileId ?? NONE,
    set: (value: string | number | undefined) => {
        if (value !== undefined && value !== picked.value) {
            values.value = withProfile(values.value, value === NONE ? null : String(value), props.drivers)
        }
    }
})
</script>

<template>
    <UFormField
        :label="t.label"
        :description="profiles.length ? t.description : t.noneYet"
        :error="error ?? undefined"
    >
        <template #hint>
            <UButton
                :to="DRIVER_PROFILE_KINDS[kind].path"
                :label="t.all"
                variant="link"
                size="sm"
                class="p-0"
                :data-testid="`${testPrefix}-all-profiles`"
            />
        </template>
        <div class="flex items-center gap-2">
            <ChoiceSelect v-model="picked" :items="items" :data-testid="`${testPrefix}-profile`" />
            <TipButton
                v-if="known"
                :to="profilePath(kind, values.profileId!)"
                :tip="t.open"
                :aria-label="t.open"
                icon="i-bi-arrow-right"
                color="neutral"
                variant="outline"
                :data-testid="`${testPrefix}-open-profile`"
            />
        </div>
    </UFormField>
</template>
