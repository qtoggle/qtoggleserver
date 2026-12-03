<script setup lang="ts">
import {computed, onUnmounted, ref, watch} from 'vue'
import {useRouter} from 'vue-router'

import type {SlaveDevice} from '@/api/types'
import {activeFilterCount, DEFAULT_FILTER, filterPorts, filterPref, PORT_FILTERS} from '@/ports/filters'
import {canAddVirtualPort, devicePorts, localId, portEntry, sortEntries} from '@/ports/ports'
import {useDataStore} from '@/stores/data'
import {strings} from '@/strings'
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
    return sortEntries(entries.filter(e => !re || re.test(`${e.label} ${e.subLabel ?? ''}`)))
})

function isChosen(filterName: string, value: string): boolean {
    const chosen = filterValues.value[filterName]
    return PORT_FILTERS.find(f => f.name === filterName)?.choices.some(c => c.value === chosen)
        ? chosen === value
        : value === DEFAULT_FILTER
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
    <div class="mx-auto flex w-full max-w-xl flex-col gap-3">
        <div class="flex items-center gap-2">
            <UInput
                v-model="search"
                icon="i-lucide-search"
                :placeholder="strings.ports.searchPorts"
                class="min-w-0 flex-1"
                data-testid="port-search"
            />
            <UPopover>
                <UButton
                    icon="i-lucide-list-filter"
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
                    <div class="flex max-w-[90vw] flex-col gap-3 p-4" data-testid="filters">
                        <div v-for="filter in PORT_FILTERS" :key="filter.name" class="flex flex-col gap-1">
                            <span class="text-xs font-medium text-muted">{{ filter.label }}</span>
                            <div class="flex gap-1">
                                <UButton
                                    v-for="choice in filter.choices"
                                    :key="choice.value"
                                    :label="choice.label"
                                    size="xs"
                                    :color="isChosen(filter.name, choice.value) ? 'primary' : 'neutral'"
                                    :variant="isChosen(filter.name, choice.value) ? 'solid' : 'outline'"
                                    :aria-pressed="isChosen(filter.name, choice.value)"
                                    :data-testid="`filter-${filter.name}-${choice.value}`"
                                    @click="data.setPref(filterPref(filter), choice.value)"
                                />
                            </div>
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
            </UPopover>
            <UModal v-if="canAdd" v-model:open="addOpen" :title="strings.ports.add.title">
                <UButton
                    icon="i-lucide-plus"
                    :label="strings.ports.add.button"
                    data-testid="add-port"
                />
                <template #body>
                    <AddPortForm :slave="slave" @added="added" @cancel="addOpen = false" />
                </template>
            </UModal>
        </div>
        <p v-if="!ownPorts.length" class="py-8 text-center text-muted">
            {{ strings.ports.noPorts }}
        </p>
        <p v-else-if="!items.length" class="py-8 text-center text-muted">
            {{ strings.ports.noMatches }}
        </p>
        <nav class="flex flex-col divide-y divide-default" data-testid="port-list">
            <RouterLink
                v-for="item in items"
                :key="item.id"
                :to="`${deviceBase}/${encodeURIComponent(localId(item.id, slave))}`"
                class="flex items-center gap-3 rounded-md px-2 py-3 hover:bg-elevated"
                :data-port="item.id"
            >
                <StatusDot :status="item.status" />
                <span class="flex min-w-0 flex-1 flex-col">
                    <span class="truncate">{{ item.label }}</span>
                    <span v-if="item.subLabel" class="truncate text-xs text-muted">{{ item.subLabel }}</span>
                </span>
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
            </RouterLink>
        </nav>
    </div>
</template>
