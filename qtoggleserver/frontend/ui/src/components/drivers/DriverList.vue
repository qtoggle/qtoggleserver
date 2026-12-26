<script setup lang="ts" generic="R extends DriverRow, K extends string">
import {useElementSize, useMediaQuery} from '@vueuse/core'
import {computed, useTemplateRef} from 'vue'
import {useRouter} from 'vue-router'

import type {ListView} from '@/client-settings'
import CardGrid from '@/components/CardGrid.vue'
import LinkCard from '@/components/LinkCard.vue'
import LinkRow from '@/components/LinkRow.vue'
import ListToolbar from '@/components/ListToolbar.vue'
import PageContainer from '@/components/PageContainer.vue'
import StatusDot from '@/components/ports/StatusDot.vue'
import SortHeader from '@/components/SortHeader.vue'
import ViewButton from '@/components/ViewButton.vue'
import {rowSearchText} from '@/drivers/rows'
import type {DriverRow, DriverSortKey} from '@/drivers/rows'
import {strings} from '@/strings'
import {useListState} from '@/utils/list-state'
import {usePageActions} from '@/utils/page-actions'
import {searchRegExp} from '@/utils/search'

/** All peripherals, or all of another kind of things that drivers run, as cards or as a table. */
const props = defineProps<{
    /** Such as `peripheral`; test ids and the search and sort state are named after it. */
    kind: string
    rows: (key?: K | DriverSortKey, descending?: boolean) => R[]
    /** The first three are the status, the name and the driver. The cells of the others go in the `cells` slot. */
    columns: {key: K | DriverSortKey, label: string, class: string}[]
    pathOf: (id: string) => string
    addPath: string
    /** The page with the profiles that they can use, if any. */
    profilesPath?: string
    /** Marks each one, instead of its status. */
    icon?: string
    texts: {search: string, add: string, none: string, noMatches: string}
    statusTitle?: (status: R['status']) => string
}>()
const view = defineModel<ListView>('view', {required: true})

const router = useRouter()
const search = useListState(`${props.kind}s:search`, '')
usePageActions(() => [
    {
        label: props.texts.add, icon: 'i-bi-plus', button: 'primary', clearIcon: true, testid: `add-${props.kind}`,
        onSelect: () => void router.push(props.addPath)
    },
    ...(props.profilesPath
        ? [{
                label: strings.driverProfiles.title, icon: 'i-bi-card-list', testid: `${props.kind}-profiles`,
                to: props.profilesPath
            }]
        : [])
])

const isWide = useMediaQuery('(min-width: 768px)')
const isTable = computed(() => isWide.value && view.value === 'list')
// Kept for the session only, not saved.
const sortKey = useListState<K | DriverSortKey>(`${props.kind}s:sort`, 'label')
const descending = useListState(`${props.kind}s:descending`, false)

// The column headers stick right under the toolbar.
const toolbar = useTemplateRef('toolbar')
const {height: toolbarHeight} = useElementSize(toolbar, undefined, {box: 'border-box'})

// Cards have no column headers to sort by
const sorted = computed(() => isTable.value ? props.rows(sortKey.value, descending.value) : props.rows())
const shown = computed(() => {
    const re = searchRegExp(search.value)

    return sorted.value.filter(row => !re || re.test(rowSearchText(row)))
})
const marker = (id: string): Record<string, string> => ({[`data-${props.kind}`]: id})
</script>

<template>
    <PageContainer>
        <ListToolbar ref="toolbar" :header-below="isTable && shown.length > 0">
            <template #search>
                <div class="flex items-center gap-2">
                    <UInput
                        v-model="search"
                        icon="i-bi-search"
                        :placeholder="texts.search"
                        class="w-full"
                        :data-testid="`${kind}-search`"
                    />
                    <ViewButton v-if="isWide" v-model="view" />
                </div>
            </template>
        </ListToolbar>
        <p v-if="!sorted.length" class="py-8 text-muted" :data-testid="`no-${kind}s`">
            {{ texts.none }}
        </p>
        <p v-else-if="!shown.length" class="py-8 text-muted">
            {{ texts.noMatches }}
        </p>
        <table v-else-if="isTable" class="w-full table-fixed text-left" :data-testid="`${kind}-table`">
            <SortHeader
                v-model:sort-key="sortKey"
                v-model:descending="descending"
                :columns="columns"
                :top="toolbarHeight"
            />
            <tbody class="divide-y divide-default">
                <LinkRow
                    v-for="row in shown"
                    :key="row.id"
                    :to="pathOf(row.id)"
                    :label="row.label"
                    :sub-label="row.subLabel"
                    v-bind="marker(row.id)"
                >
                    <template #mark>
                        <UIcon v-if="icon" :name="icon" class="size-4 text-muted" />
                        <StatusDot v-else :status="row.status" :title="statusTitle?.(row.status)" />
                    </template>
                    <td class="truncate px-3 py-3" :title="row.driver" data-cell="driver">
                        {{ row.driverName }}
                        <span v-if="row.status === 'unavailable'" class="block truncate text-xs text-error">
                            {{ strings.drivers.unavailable }}
                        </span>
                    </td>
                    <slot name="cells" :row="row" />
                </LinkRow>
            </tbody>
        </table>
        <CardGrid v-else :data-testid="`${kind}-cards`">
            <LinkCard
                v-for="row in shown"
                :key="row.id"
                :to="pathOf(row.id)"
                v-bind="marker(row.id)"
            >
                <span class="flex items-center gap-2.5">
                    <UIcon v-if="icon" :name="icon" class="size-4 shrink-0 text-muted" />
                    <StatusDot v-else :status="row.status" :title="statusTitle?.(row.status)" />
                    <span class="flex min-h-10 min-w-0 flex-col justify-center">
                        <span class="truncate font-normal">{{ row.label }}</span>
                        <span v-if="row.subLabel" class="truncate text-xs text-muted">{{ row.subLabel }}</span>
                    </span>
                </span>
                <span class="flex items-center gap-2 text-sm text-toned">
                    <UIcon name="i-bi-cpu" class="size-4 shrink-0 text-muted" />
                    <span class="truncate" :title="row.driver" data-cell="driver">{{ row.driverName }}</span>
                </span>
                <span v-if="row.status === 'unavailable'" class="flex items-center gap-2 text-sm text-error">
                    <UIcon name="i-bi-exclamation-triangle" class="size-4 shrink-0" />
                    <span class="truncate">{{ strings.drivers.unavailable }}</span>
                </span>
                <slot name="card" :row="row" />
            </LinkCard>
        </CardGrid>
    </PageContainer>
</template>
