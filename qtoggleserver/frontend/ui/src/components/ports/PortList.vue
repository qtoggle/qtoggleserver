<script setup lang="ts">
import {useElementSize, useMediaQuery} from '@vueuse/core'
import {computed, ref, useTemplateRef} from 'vue'
import {useRouter} from 'vue-router'

import type {SlaveDevice} from '@/api/types'
import ListToolbar from '@/components/ListToolbar.vue'
import PageContainer from '@/components/PageContainer.vue'
import ResponsivePopover from '@/components/ResponsivePopover.vue'
import SegmentedControl from '@/components/SegmentedControl.vue'
import {activeFilterCount, DEFAULT_FILTER, filterPorts, filterPref, PORT_FILTERS} from '@/ports/filters'
import type {PortEntry, PortSortKey} from '@/ports/ports'
import {canAddVirtualPort, devicePorts, localId, portEntry, sortEntries} from '@/ports/ports'
import {useDataStore} from '@/stores/data'
import {strings} from '@/strings'
import {formatText} from '@/utils/format'
import {useListState} from '@/utils/list-state'
import {usePageActions} from '@/utils/page-actions'
import {searchRegExp} from '@/utils/search'
import {pageScrolled} from '@/utils/top-bar'
import {useDialogHistory} from '@/utils/dialog-history'
import {useOpenWhenLoaded} from '@/utils/open-when-loaded'
import {useVirtualList} from '@/utils/virtual-list'

import AddPortForm from './AddPortForm.vue'
import PortChips from './PortChips.vue'
import StatusDot from './StatusDot.vue'

const props = defineProps<{slave: SlaveDevice | null}>()

const data = useDataStore()
const router = useRouter()
// Per device, so each device's list keeps its own.
const listKey = `ports:${props.slave?.name ?? ''}`
const search = useListState(`${listKey}:search`, '')
const addOpen = ref(false)
useDialogHistory(() => addOpen.value, () => {
    addOpen.value = false
})

const filterValues = computed(() => Object.fromEntries(
    PORT_FILTERS.map(filter => [filter.name, data.getPref(filterPref(filter))])
))
const activeFilters = computed(() => activeFilterCount(filterValues.value))

const ownPorts = computed(() => devicePorts(Object.values(data.ports), data.slaves, props.slave))
const canAdd = computed(() => !!data.mainDevice && canAddVirtualPort(data.mainDevice, props.slave, ownPorts.value))
function openAdd(): void {
    addOpen.value = true
}
usePageActions(() => canAdd.value
    ? [{
            label: strings.ports.add.button, icon: 'i-bi-plus', button: 'primary', clearIcon: true, testid: 'add-port',
            onSelect: openAdd
        }]
    : null)

const deviceBase = computed(() => `/ports/${encodeURIComponent(props.slave?.name ?? data.mainDevice?.name ?? '')}`)

// Only the main device has peripherals; the column stays hidden while none of its ports has one.
const showPeripherals = computed(() => !props.slave && ownPorts.value.some(port => data.portPeripherals.has(port.id)))

const items = computed(() => {
    const re = searchRegExp(search.value)
    const entries = filterPorts(ownPorts.value, filterValues.value)
        .map(port => portEntry(port, props.slave, data.portPeripherals.get(port.id)))
    // One string per row, so a search can span the name, the id and the peripheral.
    const text = (e: PortEntry): string => `${e.label} ${e.subLabel ?? ''} ${e.peripheralLabel ?? ''}`
    return sortEntries(entries.filter(e => !re || re.test(text(e))), sortKey.value, descending.value)
})

// Kept for the session only, not saved.
const sortKey = useListState<PortSortKey>(`${listKey}:sort`, 'label')
const descending = useListState(`${listKey}:descending`, false)
const isTable = useMediaQuery('(min-width: 768px)')
const hasTable = computed(() => isTable.value && items.value.length > 0)

// The column headers stick right under the toolbar.
const toolbar = useTemplateRef('toolbar')
const {height: toolbarHeight} = useElementSize(toolbar, undefined, {box: 'border-box'})

// A device can have hundreds of ports, which take seconds to render on slow devices.
const CARD_GAP = 8
const listElement = ref<HTMLElement | null>(null)
const virtual = useVirtualList(items, listElement, 65, computed(() => isTable.value ? 0 : CARD_GAP))

const PERIPHERAL_COLUMN = {key: 'peripheral', label: strings.ports.columns.peripheral, class: 'w-40'} as const
const columns = computed<{key: PortSortKey, label: string, class: string}[]>(() => [
    {key: 'status', label: strings.ports.columns.status, class: 'w-12'},
    {key: 'label', label: strings.ports.columns.name, class: ''},
    ...showPeripherals.value ? [PERIPHERAL_COLUMN] : [],
    {key: 'value', label: strings.ports.columns.value, class: 'w-40'},
    {key: 'type', label: strings.ports.columns.type, class: 'w-28'}
])

function sortBy(key: PortSortKey): void {
    descending.value = sortKey.value === key ? !descending.value : false
    sortKey.value = key
}

function ariaSort(key: PortSortKey): 'ascending' | 'descending' | 'none' {
    return sortKey.value !== key ? 'none' : descending.value ? 'descending' : 'ascending'
}

const portPath = (id: string): string => `${deviceBase.value}/${encodeURIComponent(localId(id, props.slave))}`
function open(item: PortEntry): void {
    void router.push(portPath(item.id))
}

function chosen(filterName: string): string {
    const value = String(filterValues.value[filterName])
    return PORT_FILTERS.find(f => f.name === filterName)?.choices.some(c => c.value === value)
        ? value
        : DEFAULT_FILTER
}

function resetFilters(): void {
    PORT_FILTERS.forEach(filter => data.setPref(filterPref(filter), DEFAULT_FILTER))
}

// The port shows up in the store with the server's `port-add` event, which may come after the answer.
const openNewPort = useOpenWhenLoaded(id => !!data.ports[id], portPath)

function added(id: string): void {
    addOpen.value = false
    openNewPort(id)
}
</script>

<template>
    <PageContainer>
        <ListToolbar ref="toolbar" :header-below="hasTable">
            <template #search>
                <UInput
                    v-model="search"
                    icon="i-bi-search"
                    :placeholder="strings.ports.searchPorts"
                    class="w-full"
                    data-testid="port-search"
                />
            </template>
            <ResponsivePopover :title="strings.ports.filtersButton">
                <UButton
                    icon="i-bi-funnel"
                    :label="strings.ports.filtersButton"
                    :color="activeFilters ? 'primary' : 'neutral'"
                    variant="outline"
                    data-testid="filters-button"
                >
                    <template v-if="activeFilters" #trailing>
                        <UBadge :label="String(activeFilters)" size="sm" data-testid="filters-count" />
                    </template>
                </UButton>
                <template #content>
                    <div class="flex max-w-full flex-col gap-3" data-testid="filters">
                        <div v-for="filter in PORT_FILTERS" :key="filter.name" class="flex flex-col gap-1">
                            <span class="text-xs font-medium text-muted">{{ filter.label }}</span>
                            <SegmentedControl
                                :model-value="chosen(filter.name)"
                                :items="filter.choices"
                                size="xs"
                                :data-testid="`filter-${filter.name}`"
                                @update:model-value="data.setPref(filterPref(filter), $event as string)"
                            />
                        </div>
                        <UButton
                            :label="strings.ports.resetFilters"
                            :disabled="!activeFilters"
                            color="neutral"
                            variant="outline"
                            size="xs"
                            class="self-end"
                            data-testid="filters-reset"
                            @click="resetFilters"
                        />
                    </div>
                </template>
            </ResponsivePopover>
        </ListToolbar>
        <UModal v-if="canAdd" v-model:open="addOpen" :title="strings.ports.add.title">
            <template #body>
                <AddPortForm :slave="slave" @added="added" @cancel="addOpen = false" />
            </template>
        </UModal>
        <p v-if="!ownPorts.length" class="py-8 text-muted">
            {{ strings.ports.noPorts }}
        </p>
        <p v-else-if="!items.length" class="py-8 text-muted">
            {{ strings.ports.noMatches }}
        </p>
        <table
            v-else-if="isTable"
            ref="listElement"
            class="w-full table-fixed text-left"
            data-testid="port-list"
        >
            <thead
                class="sticky z-4 text-xs font-medium text-muted after:absolute after:inset-y-0 after:-z-1
                    after:panel-wide after:border-b after:border-default after:bg-(--app-chrome)
                    after:transition-shadow"
                :class="pageScrolled && 'after:shadow-[0_5px_8px_-5px_rgb(0_0_0/0.2)]'"
                :style="{top: `${toolbarHeight}px`}"
            >
                <tr>
                    <th
                        v-for="column in columns"
                        :key="column.key"
                        scope="col"
                        class="p-0"
                        :class="column.class"
                        :aria-sort="ariaSort(column.key)"
                    >
                        <button
                            type="button"
                            class="flex w-full cursor-pointer items-center gap-1 rounded px-3 py-2 text-left font-medium
                                outline-0 outline-solid outline-primary/25 transition-[color,box-shadow,outline-width]
                                hover:text-highlighted focus-visible:outline-3 focus-visible:ring
                                focus-visible:ring-primary"
                            :class="sortKey === column.key ? 'text-highlighted' : ''"
                            :title="formatText(strings.ports.sortBy, {column: column.label})"
                            :data-testid="`sort-${column.key}`"
                            @click="sortBy(column.key)"
                        >
                            <span :class="column.key === 'status' ? 'sr-only' : ''">{{ column.label }}</span>
                            <UIcon
                                :name="sortKey !== column.key ? 'i-bi-arrow-down-up'
                                    : descending ? 'i-bi-arrow-down' : 'i-bi-arrow-up'"
                                class="size-4"
                                :class="sortKey === column.key ? '' : 'opacity-40'"
                            />
                        </button>
                    </th>
                    <th scope="col" class="w-24 px-3 py-2 font-medium">
                        <span class="sr-only">{{ strings.ports.columns.flags }}</span>
                    </th>
                </tr>
            </thead>
            <tbody class="divide-y divide-default">
                <tr v-if="virtual.before.value" aria-hidden="true" :style="{height: `${virtual.before.value}px`}" />
                <tr
                    v-for="{item, index} in virtual.rows.value"
                    :key="item.id"
                    :ref="virtual.measure"
                    :data-index="index"
                    class="row-interactive cursor-pointer"
                    :data-port="item.id"
                    @click="open(item)"
                >
                    <td class="px-3 py-3">
                        <StatusDot :status="item.status" />
                    </td>
                    <td class="min-w-0 px-3 py-3">
                        <div class="flex items-center gap-2">
                            <div class="flex min-h-10 min-w-0 flex-col justify-center">
                                <RouterLink
                                    :to="portPath(item.id)"
                                    class="block truncate rounded font-normal outline-0 outline-solid outline-primary/25
                                        transition-[color,box-shadow,outline-width] focus-visible:outline-3
                                        focus-visible:ring focus-visible:ring-primary"
                                    @click.stop
                                >
                                    {{ item.label }}
                                </RouterLink>
                                <span v-if="item.subLabel" class="block truncate text-xs text-muted">
                                    {{ item.subLabel }}
                                </span>
                            </div>
                        </div>
                    </td>
                    <td v-if="showPeripherals" class="truncate px-3 py-3" data-cell="peripheral">
                        <UButton
                            v-if="item.peripheralId"
                            :to="`/peripherals/${encodeURIComponent(item.peripheralId)}`"
                            :label="item.peripheralLabel ?? ''"
                            variant="link"
                            class="max-w-full px-0"
                            @click.stop
                        />
                    </td>
                    <td class="truncate px-3 py-3 tabular-nums" data-cell="value">
                        {{ item.valueText }}
                    </td>
                    <td class="truncate px-3 py-3 text-muted" data-cell="type">
                        {{ strings.ports.filters[item.type] }}
                    </td>
                    <td class="px-3 py-3">
                        <span class="flex gap-1">
                            <PortChips :type="item.type" :writable="item.writable" :virtual="item.virtual" />
                        </span>
                    </td>
                </tr>
                <tr v-if="virtual.after.value" aria-hidden="true" :style="{height: `${virtual.after.value}px`}" />
            </tbody>
        </table>
        <nav
            v-else
            ref="listElement"
            class="flex flex-col gap-2"
            data-testid="port-list"
        >
            <div
                v-if="virtual.before.value > CARD_GAP"
                aria-hidden="true"
                :style="{height: `${virtual.before.value - CARD_GAP}px`}"
            />
            <RouterLink
                v-for="{item, index} in virtual.rows.value"
                :key="item.id"
                :ref="virtual.measure"
                :data-index="index"
                :to="portPath(item.id)"
                class="flex items-center gap-3 rounded-lg px-3 py-3 ring-1 ring-default card-interactive
                    outline-primary/25 focus-visible:outline-3 focus-visible:ring-primary"
                :data-port="item.id"
            >
                <StatusDot :status="item.status" />
                <!-- A tighter line height for the name, so the gaps between the lines come out even. -->
                <span class="flex min-h-10 min-w-0 flex-1 flex-col justify-center gap-1">
                    <span class="truncate leading-5 font-normal">{{ item.label }}</span>
                    <span v-if="item.subLabel" class="truncate text-xs text-muted">{{ item.subLabel }}</span>
                    <span
                        v-if="item.peripheralLabel"
                        class="flex min-w-0 items-center gap-1 text-xs text-muted"
                        data-cell="peripheral"
                    >
                        <UIcon name="i-bi-cpu" class="size-3 shrink-0" />
                        <span class="truncate">{{ item.peripheralLabel }}</span>
                    </span>
                </span>
                <span class="min-w-14 shrink-0 text-right text-sm tabular-nums text-toned" data-cell="value">
                    {{ item.valueText }}
                </span>
                <span class="flex shrink-0 gap-1">
                    <PortChips :type="item.type" :writable="item.writable" :virtual="item.virtual" />
                </span>
            </RouterLink>
            <div
                v-if="virtual.after.value > CARD_GAP"
                aria-hidden="true"
                :style="{height: `${virtual.after.value - CARD_GAP}px`}"
            />
        </nav>
    </PageContainer>
</template>
