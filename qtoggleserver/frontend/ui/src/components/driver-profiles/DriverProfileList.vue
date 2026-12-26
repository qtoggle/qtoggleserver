<script setup lang="ts">
import type {DriverProfileKind} from '@/api/types'
import {profilesView} from '@/client-settings'
import DriverList from '@/components/drivers/DriverList.vue'
import {addProfilePath, instancesText, profilePath, profileRows} from '@/driver-profiles/driver-profiles'
import type {ProfileSortKey} from '@/driver-profiles/driver-profiles'
import type {DriverSortKey} from '@/drivers/rows'
import {useDataStore} from '@/stores/data'
import {strings} from '@/strings'

const props = defineProps<{kind: DriverProfileKind}>()

const t = strings.driverProfiles

const data = useDataStore()

const columns: {key: ProfileSortKey, label: string, class: string}[] = [
    {key: 'status', label: t.columns.status, class: 'w-12'},
    {key: 'label', label: t.columns.name, class: ''},
    {key: 'driver', label: t.columns.driver, class: 'w-1/3'},
    {key: 'instances', label: t.usedBy, class: 'w-44'}
]
const rows = (key?: 'instances' | DriverSortKey, descending?: boolean) => (
    profileRows(props.kind, Object.values(data.driverProfiles[props.kind]), data, key, descending)
)
</script>

<template>
    <DriverList
        v-model:view="profilesView"
        :kind="`${kind}-profile`"
        icon="i-bi-card-list"
        :rows="rows"
        :columns="columns"
        :path-of="id => profilePath(kind, id)"
        :add-path="addProfilePath(kind)"
        :texts="{...t, none: t.none[kind]}"
    >
        <template #cells="{row}">
            <td class="truncate px-3 py-3 text-muted" data-cell="instances">
                {{ instancesText(kind, row.instanceCount) }}
            </td>
        </template>
        <template #card="{row}">
            <span class="flex items-center gap-2 text-sm text-toned">
                <UIcon name="i-bi-link-45deg" class="size-4 shrink-0 text-muted" />
                <span class="truncate" data-cell="instances">{{ instancesText(kind, row.instanceCount) }}</span>
            </span>
        </template>
    </DriverList>
</template>
