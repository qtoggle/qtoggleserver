<script setup lang="ts">
import {computed, ref} from 'vue'

import type {DashboardNode} from '@/api/types'
import StarIcon from '@/components/StarIcon.vue'
import {DEFAULT_PANEL_PREF, defaultPanelPath, nameToId, sortedChildren} from '@/dashboard/tree'
import {useDataStore} from '@/stores/data'
import {strings} from '@/strings'
import {searchRegExp} from '@/utils/search'

const props = defineProps<{nodes: DashboardNode[], path: string[]}>()

const data = useDataStore()
const search = ref('')
const defaultPath = computed(() => defaultPanelPath(data.panels, data.getPref(DEFAULT_PANEL_PREF))?.join('/'))
const items = computed(() => {
    const re = searchRegExp(search.value)
    return sortedChildren(props.nodes)
        .filter(node => !re || re.test(node.name))
        .map((node) => {
            const ids = [...props.path, nameToId(node.name)]
            return {node, to: `/dashboard/${ids.join('/')}`, ids, isDefault: ids.join('/') === defaultPath.value}
        })
})

function setDefault(ids: string[]): void {
    data.setPref(DEFAULT_PANEL_PREF, ids)
}
</script>

<template>
    <div class="mx-auto flex max-w-xl flex-col gap-3">
        <UInput
            v-if="nodes.length"
            v-model="search"
            icon="i-lucide-search"
            :placeholder="strings.dashboard.search"
            data-testid="dashboard-search"
        />
        <p v-if="!nodes.length" class="py-8 text-center text-muted">
            {{ strings.dashboard.empty }}
        </p>
        <p v-else-if="!items.length" class="py-8 text-center text-muted">
            {{ strings.dashboard.noMatches }}
        </p>
        <nav class="flex flex-col divide-y divide-default">
            <div
                v-for="item in items"
                :key="item.node.name"
                class="flex items-center rounded-md hover:bg-elevated"
                :data-node="item.node.name"
            >
                <RouterLink :to="item.to" class="flex min-w-0 flex-1 items-center gap-3 px-2 py-3">
                    <UIcon
                        :name="item.node.type === 'group' ? 'i-lucide-folder' : 'i-lucide-layout-grid'"
                        class="size-5 shrink-0 text-muted"
                    />
                    <span class="truncate">{{ item.node.name }}</span>
                </RouterLink>
                <UTooltip
                    v-if="item.node.type === 'panel'"
                    :text="item.isDefault ? strings.dashboard.isDefaultTip : strings.dashboard.setDefaultTip"
                >
                    <UButton
                        :color="item.isDefault ? 'primary' : 'neutral'"
                        variant="ghost"
                        :aria-label="item.isDefault ? strings.dashboard.isDefault : strings.dashboard.setDefault"
                        :aria-pressed="item.isDefault"
                        data-testid="default-star"
                        :data-default="item.isDefault"
                        @click="setDefault(item.ids)"
                    >
                        <StarIcon :filled="item.isDefault" />
                    </UButton>
                </UTooltip>
            </div>
        </nav>
    </div>
</template>
