<script setup lang="ts">
import {computed, ref} from 'vue'

import type {SlaveDevice} from '@/api/types'
import PageContainer from '@/components/PageContainer.vue'
import ResponsivePopover from '@/components/ResponsivePopover.vue'
import SegmentedControl from '@/components/SegmentedControl.vue'
import {activeFilterCount, DEFAULT_FILTER, filterPorts, filterPref, PORT_FILTERS} from '@/ports/filters'
import {canAddVirtualPort, devicePorts, localId} from '@/ports/ports'
import {useDataStore} from '@/stores/data'
import {strings} from '@/strings'
import type {PageAction} from '@/utils/page-actions'
import type {PageCrumb} from '@/utils/page-crumbs'
import {useDialogHistory} from '@/utils/dialog-history'
import {useOpenWhenLoaded} from '@/utils/open-when-loaded'

import AddPortForm from './AddPortForm.vue'
import PortEntryList from './PortEntryList.vue'

const props = defineProps<{
    slave: SlaveDevice | null
    /** The page's crumbs, the last one for this list. */
    crumbs: PageCrumb[]
}>()

const data = useDataStore()
// Per device, so each device's list keeps its own.
const listKey = `ports:${props.slave?.name ?? ''}`
const addOpen = ref(false)
// New ports go into the open group: its prefix comes before the id typed.
const groupKey = ref<string | null>(null)
const addPrefix = computed(() => groupKey.value ? `${localId(groupKey.value, props.slave)}.` : '')
useDialogHistory(() => addOpen.value, () => {
    addOpen.value = false
})

const filterValues = computed(() => Object.fromEntries(
    PORT_FILTERS.map(filter => [filter.name, data.getPref(filterPref(filter))])
))
const activeFilters = computed(() => activeFilterCount(filterValues.value))

const ownPorts = computed(() => devicePorts(Object.values(data.ports), data.slaves, props.slave))
const filteredPorts = computed(() => filterPorts(ownPorts.value, filterValues.value))
const canAdd = computed(() => !!data.mainDevice && canAddVirtualPort(data.mainDevice, props.slave, ownPorts.value))
function openAdd(): void {
    addOpen.value = true
}
// The list shows them, with those of the open group.
const pageActions = computed<PageAction[]>(() => canAdd.value
    ? [{
            label: strings.ports.add.button, icon: 'i-bi-plus', button: 'primary', clearIcon: true, testid: 'add-port',
            onSelect: openAdd
        }]
    : [])

const deviceBase = computed(() => `/ports/${encodeURIComponent(props.slave?.name ?? data.mainDevice?.name ?? '')}`)

// Only the main device has peripherals; the column stays hidden while none of its ports has one.
const showPeripherals = computed(() => !props.slave && ownPorts.value.some(port => data.portPeripherals.has(port.id)))

const portPath = (id: string): string => `${deviceBase.value}/${encodeURIComponent(localId(id, props.slave))}`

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
        <PortEntryList
            :ports="ownPorts"
            :shown="activeFilters ? filteredPorts : undefined"
            :root-prefix="slave?.name"
            :crumbs="crumbs"
            :actions="pageActions"
            :slave="slave"
            :list-key="listKey"
            :port-path="portPath"
            :peripherals="showPeripherals ? data.portPeripherals : undefined"
            :empty-text="ownPorts.length ? undefined : strings.ports.noPorts"
            @group="groupKey = $event"
        >
            <template #toolbar>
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
            </template>
        </PortEntryList>
        <UModal v-if="canAdd" v-model:open="addOpen" :title="strings.ports.add.title">
            <template #body>
                <AddPortForm
                    :slave="slave"
                    :prefix="addPrefix"
                    @added="added"
                    @cancel="addOpen = false"
                />
            </template>
        </UModal>
    </PageContainer>
</template>
