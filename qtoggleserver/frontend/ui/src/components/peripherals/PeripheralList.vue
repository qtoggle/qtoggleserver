<script setup lang="ts">
import {useElementSize, useMediaQuery} from '@vueuse/core'
import {computed, useTemplateRef} from 'vue'
import {useRouter} from 'vue-router'

import {peripheralsView} from '@/client-settings'
import CardGrid from '@/components/CardGrid.vue'
import LinkCard from '@/components/LinkCard.vue'
import LinkRow from '@/components/LinkRow.vue'
import ListToolbar from '@/components/ListToolbar.vue'
import PageContainer from '@/components/PageContainer.vue'
import StatusDot from '@/components/ports/StatusDot.vue'
import SortHeader from '@/components/SortHeader.vue'
import ViewButton from '@/components/ViewButton.vue'
import type {PeripheralSortKey} from '@/peripherals/peripherals'
import {ADD_PATH, peripheralRows, rowSearchText} from '@/peripherals/peripherals'
import {portCountText} from '@/ports/ports'
import {useDataStore} from '@/stores/data'
import {strings} from '@/strings'
import {useListState} from '@/utils/list-state'
import {usePageActions} from '@/utils/page-actions'
import {searchRegExp} from '@/utils/search'

const t = strings.peripherals

const data = useDataStore()
const router = useRouter()
const search = useListState('peripherals:search', '')
function openAdd(): void {
    void router.push(ADD_PATH)
}
usePageActions(() => [
    {label: t.add, icon: 'i-bi-plus', button: 'primary', clearIcon: true, testid: 'add-peripheral', onSelect: openAdd}
])

const isWide = useMediaQuery('(min-width: 768px)')
const isTable = computed(() => isWide.value && peripheralsView.value === 'list')
// Kept for the session only, not saved.
const sortKey = useListState<PeripheralSortKey>('peripherals:sort', 'label')
const descending = useListState('peripherals:descending', false)
const columns: {key: PeripheralSortKey, label: string, class: string}[] = [
    {key: 'status', label: t.columns.status, class: 'w-12'},
    {key: 'label', label: t.columns.name, class: ''},
    {key: 'driver', label: t.columns.driver, class: 'w-2/5'},
    {key: 'ports', label: t.columns.ports, class: 'w-28'}
]

// The column headers stick right under the toolbar.
const toolbar = useTemplateRef('toolbar')
const {height: toolbarHeight} = useElementSize(toolbar, undefined, {box: 'border-box'})

const rows = computed(() => {
    const re = searchRegExp(search.value)

    // Cards have no column headers to sort by
    const sorted = isTable.value
        ? peripheralRows(Object.values(data.peripherals), sortKey.value, descending.value)
        : peripheralRows(Object.values(data.peripherals))

    return sorted.filter(row => !re || re.test(rowSearchText(row)))
})
</script>

<template>
    <PageContainer>
        <ListToolbar ref="toolbar" :header-below="isTable && rows.length > 0">
            <template #search>
                <div class="flex items-center gap-2">
                    <UInput
                        v-model="search"
                        icon="i-bi-search"
                        :placeholder="t.search"
                        class="w-full"
                        data-testid="peripheral-search"
                    />
                    <ViewButton v-if="isWide" v-model="peripheralsView" />
                </div>
            </template>
        </ListToolbar>
        <p v-if="!Object.keys(data.peripherals).length" class="py-8 text-muted" data-testid="no-peripherals">
            {{ t.none }}
        </p>
        <p v-else-if="!rows.length" class="py-8 text-muted">
            {{ t.noMatches }}
        </p>
        <table v-else-if="isTable" class="w-full table-fixed text-left" data-testid="peripheral-table">
            <SortHeader
                v-model:sort-key="sortKey"
                v-model:descending="descending"
                :columns="columns"
                :top="toolbarHeight"
            />
            <tbody class="divide-y divide-default">
                <LinkRow
                    v-for="row in rows"
                    :key="row.id"
                    :to="`/peripherals/${encodeURIComponent(row.id)}`"
                    :label="row.label"
                    :sub-label="row.label !== row.id ? row.id : null"
                    :data-peripheral="row.id"
                >
                    <template #mark>
                        <StatusDot :status="row.status" />
                    </template>
                    <td class="truncate px-3 py-3" :title="row.driver" data-cell="driver">
                        {{ row.driverName }}
                    </td>
                    <td class="truncate px-3 py-3 text-muted" data-cell="ports">
                        <!-- A disabled peripheral may have ports that aren't loaded. -->
                        {{ row.portCount || row.status !== 'disabled' ? portCountText(row.portCount) : '' }}
                    </td>
                </LinkRow>
            </tbody>
        </table>
        <CardGrid v-else data-testid="peripheral-cards">
            <LinkCard
                v-for="row in rows"
                :key="row.id"
                :to="`/peripherals/${encodeURIComponent(row.id)}`"
                :data-peripheral="row.id"
            >
                <span class="flex items-center gap-2.5">
                    <StatusDot :status="row.status" />
                    <span class="flex min-h-10 min-w-0 flex-col justify-center">
                        <span class="truncate font-normal">{{ row.label }}</span>
                        <span v-if="row.label !== row.id" class="truncate text-xs text-muted">{{ row.id }}</span>
                    </span>
                </span>
                <span class="flex items-center gap-2 text-sm text-toned">
                    <UIcon name="i-bi-cpu" class="size-4 shrink-0 text-muted" />
                    <span class="truncate" :title="row.driver" data-cell="driver">{{ row.driverName }}</span>
                </span>
            </LinkCard>
        </CardGrid>
    </PageContainer>
</template>
