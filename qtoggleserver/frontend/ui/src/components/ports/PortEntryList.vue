<script setup lang="ts">
import {useElementSize, useMediaQuery} from '@vueuse/core'
import {computed, ref, useTemplateRef, watch} from 'vue'
import type {RouteLocationRaw} from 'vue-router'
import {useRoute, useRouter} from 'vue-router'

import type {Peripheral, Port, SlaveDevice} from '@/api/types'
import LinkRow from '@/components/LinkRow.vue'
import ListToolbar from '@/components/ListToolbar.vue'
import SortHeader from '@/components/SortHeader.vue'
import TipButton from '@/components/TipButton.vue'
import {collator} from '@/ports/devices'
import {
    buildPortTree, countShown, findGroup, groupCrumbs, groupDefaultName, groupName, groupNameChange, groupsBelow,
    portGroupSettings, renamedGroup
} from '@/ports/groups'
import type {PortEntry, PortSortKey} from '@/ports/ports'
import {localId, portCountText, portEntry, sortEntries} from '@/ports/ports'
import {useDataStore} from '@/stores/data'
import {strings} from '@/strings'
import {useDialogHistory} from '@/utils/dialog-history'
import {useListState} from '@/utils/list-state'
import {useErrorToast} from '@/utils/use-error-toast'
import type {PageAction} from '@/utils/page-actions'
import {usePageActions} from '@/utils/page-actions'
import type {PageCrumb} from '@/utils/page-crumbs'
import {usePageCrumbs} from '@/utils/page-crumbs'
import {searchRegExp} from '@/utils/search'
import {useVirtualList} from '@/utils/virtual-list'

import GroupTrail from './GroupTrail.vue'
import PortChips from './PortChips.vue'
import RenameGroupForm from './RenameGroupForm.vue'
import StatusDot from './StatusDot.vue'

const props = defineProps<{
    /** All the ports of the list, which make its groups. */
    ports: Port[]
    /** The ports that pass the filters, when some are set; groups without any hide. */
    shown?: Port[]
    /** The prefix all ports of the list share, such as a slave's name, taken off before grouping. */
    rootPrefix?: string
    /** The page's crumbs, the last one for the list itself. The list adds the path of the open group. */
    crumbs: PageCrumb[]
    /** The device of the ports; null for the main device. */
    slave: SlaveDevice | null
    /** Names the search and sort state, so each list keeps its own. */
    listKey: string
    portPath: (id: string) => string
    /** The peripheral of each port; the Peripheral column shows only when given. */
    peripherals?: Map<string, Peripheral>
    /** Shown instead of the list, when set. */
    emptyText?: string
    /** The page's own actions, shown before those of the open group. */
    actions?: PageAction[]
}>()
const emit = defineEmits<{
    /** The open group's key, or null at the top of the list. */
    group: [key: string | null]
}>()

interface GroupRow {
    kind: 'group'
    rowKey: string
    key: string
    label: string
    subLabel: string
    countText: string
    /** The groups between the open one and the row, when searching all of them. */
    path: string
}

type PortRow = PortEntry & {kind: 'port', rowKey: string, path: string}
type Row = GroupRow | PortRow

const router = useRouter()
const route = useRoute()
const data = useDataStore()
const search = useListState(`${props.listKey}:search`, '')

const tree = computed(() => buildPortTree(props.ports, props.rootPrefix))
const shownIds = computed(() => props.shown ? new Set(props.shown.map(port => port.id)) : null)
const isShown = (port: Port): boolean => !shownIds.value || shownIds.value.has(port.id)
const counts = computed(() => countShown(tree.value.root, isShown))

const groupParam = computed(() => typeof route.query.group === 'string' ? route.query.group : null)
const group = computed(() => findGroup(tree.value, groupParam.value))

function groupLink(key: string): RouteLocationRaw {
    return {query: {...route.query, group: key === tree.value.root.key ? undefined : key}}
}

// When the group goes away, the URL follows to its new name, or to the closest one left. A snapshot may lack groups
// that still exist.
watch(() => data.fromServer && groupParam.value !== null && group.value.key !== groupParam.value, (moved) => {
    if (!moved) {
        return
    }
    const newKey = renamedGroup(groupParam.value!, data.renamedPorts)
    const rootKey = tree.value.root.key
    if (newKey === undefined) {
        void router.replace(groupLink(group.value.key))
    }
    // Otherwise the whole list was renamed, and shows the group once the page has followed it, with the same query
    else if (!rootKey || `${newKey}.`.startsWith(`${rootKey}.`)) {
        void router.replace(groupLink(findGroup(tree.value, newKey).key))
    }
}, {immediate: true})

// A search was for the group left behind.
watch(() => group.value.key, () => {
    search.value = ''
})
watch(() => group.value === tree.value.root ? null : group.value.key, key => emit('group', key), {immediate: true})

const settings = computed(() => portGroupSettings(data.settings))
usePageCrumbs(() => {
    const groups = groupCrumbs(group.value, settings.value)
    if (!groups.length) {
        return props.crumbs
    }
    const href = (key: string): string => router.resolve(groupLink(key)).fullPath
    const list = {...props.crumbs.at(-1)!, to: href(tree.value.root.key)}
    return [
        ...props.crumbs.slice(0, -1), list,
        ...groups.map((g, i) => ({label: g.label, to: i < groups.length - 1 ? href(g.key) : undefined}))
    ]
})

const t = strings.ports.groups
const showError = useErrorToast()
const renameOpen = ref(false)
const renaming = ref(false)
useDialogHistory(() => renameOpen.value, () => {
    renameOpen.value = false
})

const hasCustomName = computed(() => !!settings.value[group.value.key]?.display_name?.trim())

async function saveName(name: string): Promise<void> {
    const {path, value} = groupNameChange(settings.value, group.value.key, name)
    renaming.value = true
    try {
        await data.saveSetting(path, value)
        renameOpen.value = false
    }
    catch (e) {
        showError(e, t.saveFailed)
    }
    finally {
        renaming.value = false
    }
}

// The pages are only for admins, who are the only ones to name groups.
usePageActions(() => {
    const actions = [...props.actions ?? []]
    if (group.value !== tree.value.root) {
        actions.push({label: t.rename, icon: 'i-bi-pencil', testid: 'rename-group', onSelect: () => {
            renameOpen.value = true
        }})
        if (hasCustomName.value) {
            actions.push({label: t.reset, icon: 'i-bi-arrow-counterclockwise', testid: 'reset-group-name',
                onSelect: () => void saveName('')})
        }
    }
    return actions.length ? actions : null
})

// Off, the search only goes through the rows shown, as in any list.
const searchAll = useListState(`${props.listKey}:search-all`, false)
const canSearchAll = computed(() => group.value.groups.some(sub => counts.value.get(sub.key)))
const searchingAll = computed(() => searchAll.value && canSearchAll.value && !!search.value.trim())

const items = computed<Row[]>(() => {
    const re = searchRegExp(search.value)
    const start = group.value
    const scope = searchingAll.value ? groupsBelow(start) : [{group: start, trail: []}]
    const groups: GroupRow[] = []
    const ports: PortRow[] = []
    const entry = (port: Port, path: string): PortRow => ({
        ...portEntry(port, props.slave, props.peripherals?.get(port.id)), kind: 'port', rowKey: `p:${port.id}`, path
    })
    // The port named like the open group comes first, before its subgroups.
    const own = start.own && isShown(start.own) ? [entry(start.own, '')] : []
    for (const {group: g, trail} of scope) {
        // Where the group's rows sit below the open group, shown when searching all of them.
        const path = (g === start ? [] : [...trail, g]).map(p => groupName(p, settings.value)).join(' › ')
        for (const sub of g.groups) {
            const count = counts.value.get(sub.key)
            if (count) {
                groups.push({
                    kind: 'group', rowKey: `g:${sub.key}`, key: sub.key, label: groupName(sub, settings.value),
                    subLabel: localId(sub.key, props.slave), countText: portCountText(count), path
                })
            }
        }
        if (g !== start && g.own && isShown(g.own)) {
            ports.push(entry(g.own, path))
        }
        ports.push(...g.ports.filter(isShown).map(port => entry(port, path)))
    }

    // One string per row, so a search can span the name, the id, the peripheral and the groups it is in.
    const matches = (row: Row): boolean => !re || re.test(row.kind === 'group'
        ? `${row.label} ${row.subLabel} ${row.path}`
        : `${row.label} ${row.subLabel ?? ''} ${row.peripheralLabel ?? ''} ${row.path}`)
    const shownGroups = groups.filter(matches)
        .sort((a, b) => collator.compare(a.label, b.label) || collator.compare(a.key, b.key))
    if (sortKey.value === 'label' && descending.value) {
        shownGroups.reverse()
    }
    const shownPorts = sortEntries(ports.filter(matches), sortKey.value, descending.value)

    return [...own.filter(matches), ...shownGroups, ...shownPorts]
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
</script>

<template>
    <!-- The search, the table on wide screens and the cards on phones, of a list of ports. -->
    <ListToolbar ref="toolbar" :header-below="hasTable">
        <template #search>
            <div class="flex items-center gap-2">
                <UInput
                    v-model="search"
                    icon="i-bi-search"
                    :placeholder="searchAll && canSearchAll ? t.searchAllPlaceholder : strings.ports.searchPorts"
                    class="w-full"
                    data-testid="port-search"
                />
                <TipButton
                    v-if="canSearchAll"
                    :tip="t.searchAll"
                    :aria-label="t.searchAll"
                    :aria-pressed="searchAll"
                    icon="i-bi-diagram-3"
                    :color="searchAll ? 'primary' : 'neutral'"
                    :variant="searchAll ? 'soft' : 'outline'"
                    data-testid="search-all"
                    @click="searchAll = !searchAll"
                />
            </div>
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
        <SortHeader
            v-model:sort-key="sortKey"
            v-model:descending="descending"
            :columns="columns"
            :top="toolbarHeight"
        >
            <th scope="col" class="w-24 px-3 py-2 font-medium">
                <span class="sr-only">{{ strings.ports.columns.flags }}</span>
            </th>
        </SortHeader>
        <tbody class="divide-y divide-default">
            <tr v-if="virtual.before.value" aria-hidden="true" :style="{height: `${virtual.before.value}px`}" />
            <template v-for="{item, index} in virtual.rows.value" :key="item.rowKey">
                <LinkRow
                    v-if="item.kind === 'group'"
                    :ref="virtual.measure"
                    :data-index="index"
                    :to="groupLink(item.key)"
                    :label="item.label"
                    :sub-label="item.subLabel"
                    :data-group="item.key"
                >
                    <template #mark>
                        <UIcon name="i-bi-stack" class="block size-4 text-muted" />
                    </template>
                    <template #below>
                        <GroupTrail v-if="item.path" :path="item.path" />
                    </template>
                    <td v-if="showPeripherals" />
                    <td class="truncate px-3 py-3 text-muted" data-cell="value">
                        {{ item.countText }}
                    </td>
                    <td class="truncate px-3 py-3 text-muted" data-cell="type">
                        {{ t.type }}
                    </td>
                    <td class="px-3 py-3">
                        <UIcon name="i-bi-chevron-right" class="block size-4 text-muted" />
                    </td>
                </LinkRow>
                <LinkRow
                    v-else
                    :ref="virtual.measure"
                    :data-index="index"
                    :to="portPath(item.id)"
                    :label="item.label"
                    :sub-label="item.subLabel"
                    :data-port="item.id"
                >
                    <template #mark>
                        <StatusDot :status="item.status" />
                    </template>
                    <template #below>
                        <GroupTrail v-if="item.path" :path="item.path" />
                    </template>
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
                </LinkRow>
            </template>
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
        <template v-for="{item, index} in virtual.rows.value" :key="item.rowKey">
            <RouterLink
                v-if="item.kind === 'group'"
                :ref="virtual.measure"
                :data-index="index"
                :to="groupLink(item.key)"
                class="flex items-center gap-3 rounded-lg px-3 py-3 ring-1 ring-default card-interactive
                outline-primary/25 focus-visible:outline-3 focus-visible:ring-primary"
                :data-group="item.key"
            >
                <UIcon name="i-bi-stack" class="size-4 shrink-0 text-muted" />
                <span class="flex min-h-10 min-w-0 flex-1 flex-col justify-center gap-1">
                    <span class="truncate leading-5 font-normal">{{ item.label }}</span>
                    <span class="truncate text-xs text-muted">{{ item.subLabel }}</span>
                    <GroupTrail v-if="item.path" :path="item.path" />
                </span>
                <span class="shrink-0 text-right text-sm text-muted" data-cell="value">{{ item.countText }}</span>
                <UIcon name="i-bi-chevron-right" class="size-4 shrink-0 text-muted" />
            </RouterLink>
            <RouterLink
                v-else
                :ref="virtual.measure"
                :data-index="index"
                :to="portPath(item.id)"
                class="flex items-center gap-3 rounded-lg px-3 py-3 ring-1 ring-default card-interactive
                outline-primary/25 focus-visible:outline-3 focus-visible:ring-primary"
                :data-port="item.id"
            >
                <span class="flex size-4 shrink-0 items-center justify-center">
                    <StatusDot :status="item.status" />
                </span>
                <!-- A tighter line height for the name, so the gaps between the lines come out even. -->
                <span class="flex min-h-10 min-w-0 flex-1 flex-col justify-center gap-1">
                    <span class="truncate leading-5 font-normal">{{ item.label }}</span>
                    <span v-if="item.subLabel" class="truncate text-xs text-muted">{{ item.subLabel }}</span>
                    <GroupTrail v-if="item.path" :path="item.path" />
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
        </template>
        <div
            v-if="virtual.after.value > CARD_GAP"
            aria-hidden="true"
            :style="{height: `${virtual.after.value - CARD_GAP}px`}"
        />
    </nav>
    <UModal v-model:open="renameOpen" :title="t.rename">
        <template #body>
            <RenameGroupForm
                :name="groupName(group, settings)"
                :default-name="groupDefaultName(group)"
                :busy="renaming"
                @save="saveName"
                @cancel="renameOpen = false"
            />
        </template>
    </UModal>
</template>
