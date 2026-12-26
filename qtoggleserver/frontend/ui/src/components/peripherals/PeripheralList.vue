<script setup lang="ts">
import {peripheralsView} from '@/client-settings'
import DriverList from '@/components/drivers/DriverList.vue'
import {DRIVER_PROFILE_KINDS} from '@/driver-profiles/driver-profiles'
import type {DriverRow, DriverSortKey} from '@/drivers/rows'
import {ADD_PATH, peripheralPath, peripheralRows} from '@/peripherals/peripherals'
import type {PeripheralSortKey} from '@/peripherals/peripherals'
import {portCountText} from '@/ports/ports'
import {useDataStore} from '@/stores/data'
import {strings} from '@/strings'

const t = strings.peripherals

const data = useDataStore()

const columns: {key: PeripheralSortKey, label: string, class: string}[] = [
    {key: 'status', label: t.columns.status, class: 'w-12'},
    {key: 'label', label: t.columns.name, class: ''},
    {key: 'driver', label: t.columns.driver, class: 'w-2/5'},
    {key: 'ports', label: t.columns.ports, class: 'w-28'}
]
const isRunning = ({status}: DriverRow) => status !== 'disabled' && status !== 'unavailable'
const rows = (key?: 'ports' | DriverSortKey, descending?: boolean) => (
    peripheralRows(Object.values(data.peripherals), key, descending)
)
</script>

<template>
    <DriverList
        v-model:view="peripheralsView"
        kind="peripheral"
        :rows="rows"
        :columns="columns"
        :path-of="peripheralPath"
        :add-path="ADD_PATH"
        :profiles-path="DRIVER_PROFILE_KINDS.peripheral.path"
        :texts="t"
    >
        <template #cells="{row}">
            <td class="truncate px-3 py-3 text-muted" data-cell="ports">
                <!-- One that doesn't run may have ports that aren't loaded. -->
                {{ row.portCount || isRunning(row) ? portCountText(row.portCount) : '' }}
            </td>
        </template>
    </DriverList>
</template>
