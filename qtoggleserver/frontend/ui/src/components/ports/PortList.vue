<script setup lang="ts">
import {useMediaQuery} from '@vueuse/core'
import {computed, onUnmounted, ref, watch} from 'vue'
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
import {searchRegExp} from '@/utils/search'
import {useDialogHistory} from '@/utils/dialog-history'

import AddPortForm from './AddPortForm.vue'
import StatusDot from './StatusDot.vue'

const props = defineProps<{slave: SlaveDevice | null}>()

const data = useDataStore()
const toast = useToast()
const router = useRouter()
const search = ref('')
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

const deviceBase = computed(() => `/ports/${encodeURIComponent(props.slave?.name ?? data.mainDevice?.name ?? '')}`)

const items = computed(() => {
    const re = searchRegExp(search.value)
    const entries = filterPorts(ownPorts.value, filterValues.value).map(port => portEntry(port, props.slave))
    // One string per row, so a search can span the name and the id, as in the old UI.
    return sortEntries(entries.filter(e => !re || re.test(`${e.label} ${e.subLabel ?? ''}`)), sortKey.value,
        descending.value)
})

// Per visit: the sort is not saved.
const sortKey = ref<PortSortKey>('label')
const descending = ref(false)
const isTable = useMediaQuery('(min-width: 768px)')

const COLUMNS: {key: PortSortKey, label: string, class: string}[] = [
    {key: 'status', label: strings.ports.columns.status, class: 'w-12'},
    {key: 'label', label: strings.ports.columns.name, class: ''},
    {key: 'value', label: strings.ports.columns.value, class: 'w-40'},
    {key: 'type', label: strings.ports.columns.type, class: 'w-28'}
]

function sortBy(key: PortSortKey): void {
    descending.value = sortKey.value === key ? !descending.value : false
    sortKey.value = key
}

function ariaSort(key: PortSortKey): 'ascending' | 'descending' | 'none' {
    return sortKey.value !== key ? 'none' : descending.value ? 'descending' : 'ascending'
}

const portPath = (item: PortEntry): string => `${deviceBase.value}/${encodeURIComponent(localId(item.id, props.slave))}`
function open(item: PortEntry): void {
    void router.push(portPath(item))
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

/** How long to wait for the server to announce a new port, in milliseconds. */
const OPEN_NEW_PORT_TIMEOUT = 10 * 1000
let stopWaiting: (() => void) | null = null

// The port shows up in the store with the server's `port-add` event, which may come after the answer.
function added(id: string): void {
    addOpen.value = false
    toast.add({title: strings.ports.add.added, color: 'success'})

    stopWaiting?.()
    const open = (): void => {
        stopWaiting?.()
        void router.push(`${deviceBase.value}/${encodeURIComponent(localId(id, props.slave))}`)
    }
    if (data.ports[id]) {
        open()
        return
    }
    const stopWatch = watch(() => data.ports[id], (port) => {
        if (port) {
            open()
        }
    })
    const timer = setTimeout(() => stopWaiting?.(), OPEN_NEW_PORT_TIMEOUT)
    stopWaiting = () => {
        stopWatch()
        clearTimeout(timer)
        stopWaiting = null
    }
}

onUnmounted(() => stopWaiting?.())
</script>

<template>
    <PageContainer>
        <ListToolbar>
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
                    variant="subtle"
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
                            variant="ghost"
                            size="xs"
                            class="self-end"
                            data-testid="filters-reset"
                            @click="resetFilters"
                        />
                    </div>
                </template>
            </ResponsivePopover>
            <UModal v-if="canAdd" v-model:open="addOpen" :title="strings.ports.add.title">
                <UButton
                    icon="i-bi-plus"
                    :label="strings.ports.add.button"
                    data-testid="add-port"
                />
                <template #body>
                    <AddPortForm :slave="slave" @added="added" @cancel="addOpen = false" />
                </template>
            </UModal>
        </ListToolbar>
        <p v-if="!ownPorts.length" class="py-8 text-muted">
            {{ strings.ports.noPorts }}
        </p>
        <p v-else-if="!items.length" class="py-8 text-muted">
            {{ strings.ports.noMatches }}
        </p>
        <table v-else-if="isTable" class="w-full table-fixed text-left" data-testid="port-list">
            <thead class="border-b border-default text-xs font-medium text-muted">
                <tr>
                    <th
                        v-for="column in COLUMNS"
                        :key="column.key"
                        scope="col"
                        class="p-0"
                        :class="column.class"
                        :aria-sort="ariaSort(column.key)"
                    >
                        <button
                            type="button"
                            class="flex w-full cursor-pointer items-center gap-1 rounded px-3 py-2 text-left font-medium
                                outline-none hover:text-highlighted focus-visible:ring-2 focus-visible:ring-primary"
                            :class="sortKey === column.key ? 'text-highlighted' : ''"
                            :title="formatText(strings.ports.sortBy, {column: column.label})"
                            :data-testid="`sort-${column.key}`"
                            @click="sortBy(column.key)"
                        >
                            <span :class="column.key === 'status' ? 'sr-only' : ''">{{ column.label }}</span>
                            <UIcon
                                :name="sortKey !== column.key ? 'i-bi-arrow-down-up'
                                    : descending ? 'i-bi-arrow-down' : 'i-bi-arrow-up'"
                                class="size-3"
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
                <tr
                    v-for="item in items"
                    :key="item.id"
                    class="cursor-pointer transition-colors hover:bg-elevated has-[a:focus-visible]:bg-elevated"
                    :data-port="item.id"
                    @click="open(item)"
                >
                    <td class="px-3 py-3">
                        <StatusDot :status="item.status" />
                    </td>
                    <td class="min-w-0 px-3 py-3">
                        <RouterLink
                            :to="portPath(item)"
                            class="block truncate rounded font-normal outline-none focus-visible:ring-2
                                focus-visible:ring-primary"
                            @click.stop
                        >
                            {{ item.label }}
                        </RouterLink>
                        <span v-if="item.subLabel" class="block truncate text-xs text-muted">{{ item.subLabel }}</span>
                    </td>
                    <td class="truncate px-3 py-3 tabular-nums" data-cell="value">
                        {{ item.valueText }}
                    </td>
                    <td class="truncate px-3 py-3 text-muted" data-cell="type">
                        {{ strings.ports.filters[item.type] }}
                    </td>
                    <td class="px-3 py-3">
                        <span class="flex gap-1">
                            <span
                                v-if="item.writable"
                                class="rounded bg-orange-500 px-1.5 text-xs font-semibold text-white"
                                :title="strings.ports.writable"
                                data-badge="W"
                            >W</span>
                            <span
                                v-if="item.virtual"
                                class="rounded bg-fuchsia-500 px-1.5 text-xs font-semibold text-white"
                                :title="strings.ports.virtual"
                                data-badge="V"
                            >V</span>
                        </span>
                    </td>
                </tr>
            </tbody>
        </table>
        <nav v-else class="flex flex-col gap-2" data-testid="port-list">
            <RouterLink
                v-for="item in items"
                :key="item.id"
                :to="portPath(item)"
                class="flex items-center gap-3 rounded-lg bg-elevated/50 px-3 py-3 ring-1 ring-default transition
                    hover:bg-elevated hover:ring-accented focus-visible:ring-2 focus-visible:ring-primary"
                :data-port="item.id"
            >
                <StatusDot :status="item.status" />
                <span class="flex min-w-0 flex-1 flex-col">
                    <span class="truncate font-normal">{{ item.label }}</span>
                    <span v-if="item.subLabel" class="truncate text-xs text-muted">{{ item.subLabel }}</span>
                </span>
                <span class="min-w-14 shrink-0 text-right text-sm tabular-nums text-toned" data-cell="value">
                    {{ item.valueText }}
                </span>
                <span class="flex w-11 shrink-0 gap-1">
                    <span
                        v-if="item.writable"
                        class="rounded bg-orange-500 px-1.5 text-xs font-semibold text-white"
                        :title="strings.ports.writable"
                        data-badge="W"
                    >W</span>
                    <span
                        v-if="item.virtual"
                        class="rounded bg-fuchsia-500 px-1.5 text-xs font-semibold text-white"
                        :title="strings.ports.virtual"
                        data-badge="V"
                    >V</span>
                </span>
            </RouterLink>
        </nav>
    </PageContainer>
</template>
