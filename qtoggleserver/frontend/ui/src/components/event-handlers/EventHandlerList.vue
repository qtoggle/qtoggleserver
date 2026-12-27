<script setup lang="ts">
import {eventHandlersView} from '@/client-settings'
import DriverList from '@/components/drivers/DriverList.vue'
import {DRIVER_PROFILE_KINDS} from '@/driver-profiles/driver-profiles'
import type {DriverSortKey} from '@/drivers/rows'
import {ADD_PATH, handlerPath, handlerRows} from '@/event-handlers/event-handlers'
import type {HandlerSortKey} from '@/event-handlers/event-handlers'
import {useDataStore} from '@/stores/data'
import {strings} from '@/strings'

const t = strings.eventHandlers

const data = useDataStore()

const columns: {key: HandlerSortKey, label: string, class: string}[] = [
    {key: 'status', label: t.columns.status, class: 'w-12'},
    {key: 'label', label: t.columns.name, class: ''},
    {key: 'driver', label: t.columns.driver, class: 'w-1/4'},
    {key: 'events', label: t.columns.events, class: 'w-1/4'}
]
const rows = (key?: 'events' | DriverSortKey, descending?: boolean) => (
    handlerRows(Object.values(data.eventHandlers), data.driverProfiles['event-handler'], key, descending)
)
</script>

<template>
    <DriverList
        v-model:view="eventHandlersView"
        kind="handler"
        :rows="rows"
        :columns="columns"
        :path-of="handlerPath"
        :add-path="ADD_PATH"
        :profiles-path="DRIVER_PROFILE_KINDS['event-handler'].path"
        :texts="t"
        :status-title="status => t.statuses[status]"
    >
        <template #cells="{row}">
            <td class="truncate px-3 py-3 text-muted" :title="row.events" data-cell="events">
                {{ row.events }}
            </td>
        </template>
        <template #card="{row}">
            <span v-if="row.events" class="flex items-center gap-2 text-sm text-toned">
                <UIcon name="i-bi-lightning" class="size-4 shrink-0 text-muted" />
                <span class="truncate" :title="row.events" data-cell="events">{{ row.events }}</span>
            </span>
        </template>
    </DriverList>
</template>
