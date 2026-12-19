<script setup lang="ts">
import {useElementSize, useMediaQuery} from '@vueuse/core'
import {computed, ref, useTemplateRef} from 'vue'
import {useRouter} from 'vue-router'

import type {Peripheral, Port, SlaveDevice} from '@/api/types'
import ListToolbar from '@/components/ListToolbar.vue'
import type {PortEntry, PortSortKey} from '@/ports/ports'
import {portEntry, sortEntries} from '@/ports/ports'
import {strings} from '@/strings'
import {formatText} from '@/utils/format'
import {useListState} from '@/utils/list-state'
import {searchRegExp} from '@/utils/search'
import {pageScrolled} from '@/utils/top-bar'
import {useVirtualList} from '@/utils/virtual-list'

import PortChips from './PortChips.vue'
import StatusDot from './StatusDot.vue'

const props = defineProps<{
    ports: Port[]
    /** The device of the ports; null for the main device. */
    slave: SlaveDevice | null
    /** Names the search and sort state, so each list keeps its own. */
    listKey: string
    portPath: (id: string) => string
    /** The peripheral of each port; the Peripheral column shows only when given. */
    peripherals?: Map<string, Peripheral>
    /** Shown instead of the list, when set. */
    emptyText?: string
}>()

const router = useRouter()
const search = useListState(`${props.listKey}:search`, '')

const items = computed(() => {
    const re = searchRegExp(search.value)
    const entries = props.ports.map(port => portEntry(port, props.slave, props.peripherals?.get(port.id)))
    // One string per row, so a search can span the name, the id and the peripheral.
    const text = (e: PortEntry): string => `${e.label} ${e.subLabel ?? ''} ${e.peripheralLabel ?? ''}`
    return sortEntries(entries.filter(e => !re || re.test(text(e))), sortKey.value, descending.value)
})

// Kept for the session only, not saved.
const sortKey = useListState<PortSortKey>(`${props.listKey}:sort`, 'label')
const descending = useListState(`${props.listKey}:descending`, false)
const isTable = useMediaQuery('(min-width: 768px)')
const hasTable = computed(() => isTable.value && items.value.length > 0)

// The column headers stick right under the toolbar.
const toolbar = useTemplateRef('toolbar')
const {height: toolbarHeight} = useElementSize(toolbar, undefined, {box: 'border-box'})

// A list can have hundreds of ports, which take seconds to render on slow devices.
const CARD_GAP = 8
const listElement = ref<HTMLElement | null>(null)
const virtual = useVirtualList(items, listElement, 65, computed(() => isTable.value ? 0 : CARD_GAP))

const showPeripherals = computed(() => !!props.peripherals)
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

function open(item: PortEntry): void {
    void router.push(props.portPath(item.id))
}
</script>

<template>
    <!-- The search, the table on wide screens and the cards on phones, of a list of ports. -->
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
        <slot name="toolbar" />
    </ListToolbar>
    <p v-if="emptyText" class="py-8 text-muted">
        {{ emptyText }}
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
</template>
